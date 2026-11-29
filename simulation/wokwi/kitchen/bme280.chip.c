// CASAHOST Kitchen environmental sensor for Wokwi.
// The custom chip models a BME280-compatible I2C sensor so the firmware
// exercises the same I2C binding used by the retained CASAHOST CONFIG.

#include "wokwi-api.h"
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const uint8_t CALIB_88[26] = {
    0x70, 0x6B, 0x43, 0x67, 0x18, 0xFC, 0x7D, 0x8E,
    0x43, 0xD6, 0xD0, 0x0B, 0x27, 0x0B, 0x8C, 0x00,
    0xF9, 0xFF, 0x8C, 0x3C, 0xF8, 0xC6, 0x70, 0x17,
    0x4B, 0x4B
};

static const uint8_t CALIB_E1[7] = {
    // H2=362, H3=0, H4=325, H5=50, H6=30.
    // These are valid BME280 humidity calibration values and keep the
    // compensation curve well-defined for the editable sensor control.
    0x6A, 0x01, 0x00, 0x14, 0x25, 0x03, 0x1E
};

typedef struct {
    uint8_t ptr;
    uint8_t write_phase;
    uint8_t ctrl_hum;
    uint8_t ctrl_meas;
    uint8_t config_reg;
    uint8_t raw[8];
    uint32_t temperature_attr;
    uint32_t pressure_attr;
    uint32_t humidity_attr;
} chip_state_t;

static int32_t decode_temperature_fine(uint32_t adc_temperature) {
    int32_t var1 = (int32_t)(adc_temperature / 8U) - (27504 * 2);
    var1 = (var1 * 26435) / 2048;

    int32_t var2 = (int32_t)(adc_temperature / 16U) - 27504;
    var2 = (((var2 * var2) / 4096) * -1000) / 16384;

    return var1 + var2;
}

static float decode_humidity(uint16_t adc_humidity, int32_t t_fine) {
    // This mirrors Adafruit_BME280::readHumidity() for the calibration
    // registers exposed above. Keep the arithmetic in 64-bit intermediates
    // so the custom chip does not depend on signed-overflow behavior.
    const int32_t dig_H1 = 75;
    const int32_t dig_H2 = 362;
    const int32_t dig_H3 = 0;
    const int32_t dig_H4 = 325;
    const int32_t dig_H5 = 50;
    const int32_t dig_H6 = 30;

    int64_t var1 = (int64_t)t_fine - 76800;
    int64_t var2 = (int64_t)adc_humidity * 16384;
    int64_t var3 = (int64_t)dig_H4 * 1048576;
    int64_t var4 = (int64_t)dig_H5 * var1;
    int64_t var5 = (var2 - var3 - var4 + 16384) / 32768;

    var2 = (var1 * dig_H6) / 1024;
    var3 = (var1 * dig_H3) / 2048;
    var4 = ((var2 * (var3 + 32768)) / 1024) + 2097152;
    var2 = ((var4 * dig_H2) + 8192) / 16384;
    var3 = var5 * var2;
    var4 = (((var3 / 32768) * (var3 / 32768)) / 128);
    var5 = var3 - ((var4 * dig_H1) / 16);

    if (var5 < 0) var5 = 0;
    if (var5 > 419430400) var5 = 419430400;

    return (float)(var5 / 4096) / 1024.0f;
}

static uint16_t encode_humidity(float target_humidity, int32_t t_fine) {
    if (target_humidity <= 0.0f) return 0;
    if (target_humidity >= 100.0f) return 65535;

    uint32_t low = 0;
    uint32_t high = 65535;

    // The compensated humidity curve is monotonic for the calibration above.
    // Find the first ADC value at or above the requested slider value.
    for (int iteration = 0; iteration < 16; ++iteration) {
        const uint16_t middle = (uint16_t)((low + high) / 2U);
        if (decode_humidity(middle, t_fine) < target_humidity) {
            low = (uint32_t)middle + 1U;
        } else {
            high = middle;
        }
    }

    const uint16_t upper = (uint16_t)low;
    const uint16_t lower = upper > 0 ? (uint16_t)(upper - 1U) : upper;
    const float upper_error = fabsf(decode_humidity(upper, t_fine) - target_humidity);
    const float lower_error = fabsf(decode_humidity(lower, t_fine) - target_humidity);

    return lower_error <= upper_error ? lower : upper;
}

static void update_raw(chip_state_t *chip) {
    const double temperature = attr_read_float(chip->temperature_attr);
    const uint32_t pressure = attr_read(chip->pressure_attr);
    const double humidity = attr_read_float(chip->humidity_attr);

    // Approximate the BME280 temperature ADC using the fixed calibration
    // values above. The Adafruit driver then performs normal compensation.
    const int32_t target_t_fine = (int32_t)(temperature * 5120.0);
    const int32_t adc_temperature_8 = target_t_fine * 2048 / 26435 + 27504 * 2;
    const uint32_t adc_temperature = (uint32_t)(adc_temperature_8 * 8);
    const int32_t decoded_t_fine = decode_temperature_fine(adc_temperature);
    uint32_t adc_pressure = (uint32_t)((uint64_t)(pressure * 100 - 30000) * 0xFFFFF / 80000);   
    uint32_t adc_humidity = encode_humidity((float)humidity, decoded_t_fine);
    if (adc_pressure > 0xFFFFF) {
        adc_pressure = 0xFFFFF;
    }

    if (adc_humidity > 0xFFFF) {
        adc_humidity = 0xFFFF;
    }

    chip->raw[0] = (adc_pressure >> 12) & 0xFF;
    chip->raw[1] = (adc_pressure >> 4) & 0xFF;
    chip->raw[2] = (adc_pressure & 0x0F) << 4;
    chip->raw[3] = (adc_temperature >> 12) & 0xFF;
    chip->raw[4] = (adc_temperature >> 4) & 0xFF;
    chip->raw[5] = (adc_temperature & 0x0F) << 4;
    chip->raw[6] = (adc_humidity >> 8) & 0xFF;
    chip->raw[7] = adc_humidity & 0xFF;
}

static uint8_t read_reg(chip_state_t *chip, uint8_t reg) {
    if (reg == 0xD0) {
        return 0x60;
    }
    if (reg >= 0x88 && reg <= 0xA1) {
        return CALIB_88[reg - 0x88];
    }
    if (reg >= 0xE1 && reg <= 0xE7) {
        return CALIB_E1[reg - 0xE1];
    }
    if (reg >= 0xF7 && reg <= 0xFE) {
        return chip->raw[reg - 0xF7];
    }
    if (reg == 0xF2) {
        return chip->ctrl_hum;
    }
    if (reg == 0xF3) {
        return 0x00;
    }
    if (reg == 0xF4) {
        return chip->ctrl_meas;
    }
    if (reg == 0xF5) {
        return chip->config_reg;
    }
    return 0x00;
}

static bool on_i2c_connect(void *user_data, uint32_t address, bool connect) {
    chip_state_t *chip = (chip_state_t *)user_data;
    chip->write_phase = 0;
    (void)connect;
    return address == 0x76;
}

static void on_i2c_disconnect(void *user_data) {
    chip_state_t *chip = (chip_state_t *)user_data;
    chip->write_phase = 0;
}

static uint8_t on_i2c_read(void *user_data) {
    chip_state_t *chip = (chip_state_t *)user_data;
    const uint8_t value = read_reg(chip, chip->ptr);
    chip->ptr++;
    return value;
}

static bool on_i2c_write(void *user_data, uint8_t data) {
    chip_state_t *chip = (chip_state_t *)user_data;

    if (chip->write_phase == 0) {
        chip->ptr = data;
        chip->write_phase = 1;
        return true;
    }

    const uint8_t reg = chip->ptr++;
    if (reg == 0xE0 && data == 0xB6) {
        chip->ctrl_hum = 0x00;
        chip->ctrl_meas = 0x00;
        chip->config_reg = 0x00;
        update_raw(chip);
    } else if (reg == 0xF2) {
        chip->ctrl_hum = data;
    } else if (reg == 0xF4) {
        chip->ctrl_meas = data;
        if ((data & 0x03) != 0) {
            update_raw(chip);
        }
    } else if (reg == 0xF5) {
        chip->config_reg = data;
    }

    return true;
}

static void timer_callback(void *user_data) {
    update_raw((chip_state_t *)user_data);
}

void chip_init(void) {
    chip_state_t *chip = malloc(sizeof(chip_state_t));
    memset(chip, 0, sizeof(chip_state_t));

    chip->temperature_attr = attr_init_float("temperature", 24.0f);
    chip->pressure_attr = attr_init("pressure", 1013);
    chip->humidity_attr = attr_init_float("humidity", 45.0f);
    update_raw(chip);

    const i2c_config_t config = {
        .user_data = chip,
        .address = 0x76,
        .scl = pin_init("SCL", INPUT_PULLUP),
        .sda = pin_init("SDA", INPUT_PULLUP),
        .connect = on_i2c_connect,
        .read = on_i2c_read,
        .write = on_i2c_write,
        .disconnect = on_i2c_disconnect,
    };
    i2c_init(&config);

    const timer_config_t timer_config = {
        .callback = timer_callback,
        .user_data = chip,
    };
    timer_t timer = timer_init(&timer_config);
    timer_start(timer, 500000, true);

    printf("[BME280] I2C sensor ready at 0x76\n");
}
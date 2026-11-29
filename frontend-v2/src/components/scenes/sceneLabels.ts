export function friendlyActionLabel(capabilityCode: string): string {
  const code = capabilityCode.toUpperCase();
  if (code.includes('TURN_ON')) return 'Turn on';
  if (code.includes('TURN_OFF')) return 'Turn off';
  if (code.includes('BRIGHTNESS')) return 'Set the brightness';
  if (code.includes('TEMPERATURE')) return 'Set the temperature';
  if (code.includes('OPEN')) return 'Open';
  if (code.includes('CLOSE')) return 'Close';
  if (code.includes('UNLOCK')) return 'Unlock';
  if (code.includes('LOCK')) return 'Lock';
  if (code.includes('STOP')) return 'Stop';
  if (code.includes('MODE')) return 'Choose a mode';
  if (code.includes('FAN_SPEED')) return 'Set the fan speed';
  if (code.includes('COLOR')) return 'Choose a colour';
  return 'Update the setting';
}

export function friendlyParameterLabel(parameterKey: string): string {
  const key = parameterKey.toLowerCase();
  if (key === 'brightness') return 'Brightness';
  if (key === 'temperature') return 'Temperature';
  if (key === 'fanspeed') return 'Fan speed';
  if (key === 'color' || key === 'colour') return 'Colour';
  if (key === 'mode') return 'Mode';
  return parameterKey.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
}

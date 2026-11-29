# CASAHOST domain model

Phase 3 defines the frontend domain vocabulary used by later repository, service, and API layers.
It contains no persistence, mock records, authorization resolver, or business screen behavior.

## Equipment lifecycle

```text
DeviceModel
  technical identity and supported capabilities
      ↓
DeviceCatalogItem
  whether CASAHOST supports and approves that model
      ↓
DeviceInventoryItem
  one physical serialized unit in CASAHOST stock
      ↓
DeviceInstance
  the operational identity of that deployed physical unit
      ↓
PropertyDeviceAssignment
  which property contains the installed unit
      ↓
RoomDeviceAssignment
  which room contains the unit
```

These concepts must never be collapsed into one generic `Device` record. Inventory availability is
not an installation, and installation is not user authorization.

## Capability model

`DeviceCapability` groups supported behavior. `DeviceCommandDefinition` describes an executable or
read-only operation, its parameters, and its security classification.

Command policy levels are:

```text
READ_ONLY      read state/events; never treated as a control
STANDARD       ordinary comfort and climate control
SENSITIVE      locks, alarms, and security detection; confirmation and audit required
ADMINISTRATIVE pairing, configuration, user management, firmware, and gateway administration
```

Capability profiles prevent invalid commands from being offered. For example, `SENSOR` contains
only `READ_STATE` and `READ_EVENTS`; it cannot support power, lock, or configuration commands.

## User authorization policy

```text
User
  ↓ active HouseMember relationship
House
  ↓ active PropertyDeviceAssignment
DeviceInstance
  ↓ DeviceModel capabilities
DeviceCapability / DeviceCommandDefinition
  ↓ policy layers
UserDevicePermission / UserDeviceCapabilityPermission
```

Policy records support `ALLOW`, `DENY`, and `INHERIT` at property, room, device, and individual
capability-command scope. They carry the administrator who made the change and an optional reason.

The later resolver will evaluate inputs in this conceptual order:

```text
Role baseline
+ active property membership
+ contract and plan policy
+ active installed-device assignment
+ supported device capability
+ property / room / device policy
+ explicit command grant or denial
+ temporary restrictions
+ system safety restrictions
= effective ALLOW or DENY with explanation
```

The renderer will edit and explain policy, but it is never the authorization authority. Spring Boot
must independently resolve and enforce the same policy before any device command is submitted to
MQTT or equipment.

## Security records

Activation codes contain lifecycle metadata but not a reusable plaintext credential. Web QR login
records contain an opaque challenge identifier only—never a password, JWT, activation PIN, or
database/device secret. Permission and security changes are shaped for future audit events.

## Type boundaries

Entity IDs are branded TypeScript strings. A `HouseId`, `RoomId`, `DeviceModelId`, inventory ID,
and installed `DeviceInstanceId` are not interchangeable at compile time. Dates and timestamps are
also distinguished from ordinary strings.


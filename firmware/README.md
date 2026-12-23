# Optional 100 Hz optical and motion bridge

**Bench prototype.** Cross-compiled for ESP32. No physical test, flash or physiological validation. This is a reference part list, not a claim about an unknown board. Verify actual part markings, voltage levels, pullups and USB power before assembly. A bare MAX30102 needs separate supply rails. Use the specified breakout. The DFRobot SEN0344 V2 has an intervening MCU and is outside this profile.

|USB-powered Espressif ESP32-DevKitC V4 with ESP32-WROOM-32E|MAXREFDES117# with MAX30102|Adafruit MPU6050 breakout|
|---|---|---|
|3V3|VIN|Vin|
|GND|GND|GND|
|IO21|SDA|SDA|
|IO22|SCL|SCL|

Use common ground, short jumper wires and one USB data cable. Disconnect USB for wiring. Keep AD0 at its default low setting. Leave interrupts disconnected. Use only one power source. Place the motion sensor beside the optical board on the same fixture. No participant contact is needed to verify transport.

Primary references include [Espressif headers](https://documentation.espressif.com/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html), [MAXREFDES117](https://www.analog.com/en/resources/reference-designs/maxrefdes117.html), [MAX30102 registers](https://www.analog.com/media/en/technical-documentation/data-sheets/MAX30102.pdf), [Adafruit pins](https://learn.adafruit.com/mpu6050-6-dof-accelerometer-and-gyro/pinouts) and the [MPU register map](https://hw101.tbs1.de/mpu6050/doc/MPU-6000-6050-Register-Map.pdf). The esp32dev profile targets the classic ESP32 with 4 MB flash. PlatformIO espressif32 6.10.0 supplies the Arduino Wire driver. No extra sensor library.

## Build and inspect

From the repository root, use an environment separate from the application.

```powershell
py -3.12 -m venv .pio-env
.\.pio-env\Scripts\python.exe -m pip install platformio==6.1.18
.\.pio-env\Scripts\pio.exe run -d firmware
.\.pio-env\Scripts\pio.exe device list
py -3.12 firmware\simulate.py --samples 800 --realtime
py -3.12 firmware\simulate.py --legacy --motion
```

The sender prints generated lines to stdout. No hardware is opened. The Node integration test pipes both formats into the same parser used by Web Serial. The samples folder contains synthetic packet-format examples. Only after verifying the board profile, wiring, intended port and permission to replace its firmware, manually select the correct COM port. Flash is a separate action that replaces existing firmware.

```powershell
$port = Read-Host 'Confirmed ESP32 COM port'
.\.pio-env\Scripts\pio.exe run -d firmware -t upload --upload-port $port
.\.pio-env\Scripts\pio.exe device monitor --port $port --baud 115200
```

Close the monitor before selecting USB in ARGUS. Check identities at 0x57 and 0x68, sample counts, clipping, current, motion coupling and timestamps on the bench. Check overrun and disconnection behavior. Measure effective sampling and IMU skew before interpreting data.

## Protocol

115200 baud, 8N1, ASCII, LF or CRLF. Legacy lines are device milliseconds, IR counts and x/y/z acceleration in g. Red and gyro are unknown. A2 format follows.

```text
A2,seq,ms,red,ir,ax,ay,az[,gx,gy,gz],flags*CCCC
```

The four uppercase hex digits are CRC-16/CCITT-FALSE over bytes before the star. Initial value 0xFFFF, polynomial 0x1021, no reflection or final XOR. Sequence and milliseconds use unsigned 32-bit counters. Optical counts are 18-bit. Axes are signed mg, gyro in tenths of a degree per second. Bit zero signals a device or I²C failure, bit one a backlog or overflow. The host rejects nonzero flags. Polling uses 400 kHz I²C, FIFO averaging 1, 100 Hz, 411 µs, both LEDs and the latest MPU sample at each optical read. Device time is a host-board read timestamp. Sensor clocks are not phase locked. The frame limit of 104 characters plus LF uses at most 105,000 bit/s at 100 Hz with 8N1. Full UART buffers drop lines and advance sequence. FIFO backlogs are cleared instead of fabricating paired readings.

The receiver segments on sequence gaps, backwards time, rollover, timing jumps, malformed frames, stale arrivals and resets. It requires a new eight-second clean window. Connection loss requires explicit restart. Contec CMS50EA remains unsupported pending verified raw transport, timing and permissions.

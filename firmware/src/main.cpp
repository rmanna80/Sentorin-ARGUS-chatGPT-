#include <Arduino.h>
#include <Wire.h>
#include "packet.h"

constexpr uint8_t OPT = 0x57, IMU = 0x68;
uint32_t sequenceNumber = 0;
bool ready = false;

bool writeReg(uint8_t device, uint8_t reg, uint8_t value) {
  Wire.beginTransmission(device);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}
bool readReg(uint8_t device, uint8_t reg, uint8_t *dest, uint8_t count) {
  Wire.beginTransmission(device);
  Wire.write(reg);
  if (Wire.endTransmission(false) || Wire.requestFrom(device, count) != count)
    return false;
  while (count--) *dest++ = Wire.read();
  return true;
}
bool clearFIFO() {
  return writeReg(OPT, 4, 0) && writeReg(OPT, 5, 0) && writeReg(OPT, 6, 0);
}
bool configure() {
  uint8_t id;
  if (!readReg(OPT, 0xff, &id, 1) || id != 0x15 ||
      !readReg(IMU, 0x75, &id, 1) || id != 0x68 ||
      !writeReg(OPT, 9, 0x40)) return false;
  delay(100);
  // MPU6050 DLPF enabled, 1 kHz / 10, ±2 g and ±250 degrees/s.
  // MAX30102 FIFO averaging 1, 4096 nA, 100 Hz, 411 us, red + IR.
  return writeReg(IMU, 0x6b, 1) && writeReg(IMU, 0x1a, 3) &&
         writeReg(IMU, 0x19, 9) && writeReg(IMU, 0x1b, 0) &&
         writeReg(IMU, 0x1c, 0) && clearFIFO() &&
         writeReg(OPT, 8, 0) && writeReg(OPT, 0x0a, 0x27) &&
         writeReg(OPT, 0x0c, 0x1f) && writeReg(OPT, 0x0d, 0x1f) &&
         writeReg(OPT, 9, 3);
}
void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22, 400000);
  ready = configure();
}
void loop() {
  uint8_t fifo[3], data[6], imu[14];
  unsigned flags = 0;
  int axis[6] = {};
  uint32_t red = 0, ir = 0;
  if (!ready || !readReg(OPT, 4, fifo, 3)) {
    flags = 1;
  } else if (fifo[1] || ((fifo[0]-fifo[2]) & 31) > 1) {
    flags = 2;
    ready = clearFIFO();
  } else if (fifo[0] == fifo[2]) {
    delay(1);
    return;
  } else if (!readReg(OPT, 7, data, 6) || !readReg(IMU, 0x3b, imu, 14)) {
    flags = 1;
  } else {
    red = ((data[0]&3)<<16) | (data[1]<<8) | data[2];
    ir = ((data[3]&3)<<16) | (data[4]<<8) | data[5];
    for (int i=0; i<6; ++i) {
      int off = 2*i + (i>=3 ? 2 : 0);
      int16_t raw = int16_t((imu[off]<<8) | imu[off+1]);
      axis[i] = i<3 ? raw*1000/16384 : raw*10/131;
    }
  }
  char packet[108];
  int n = encode(packet, sequenceNumber++, millis(), red, ir, axis, flags);
  if (n && Serial.availableForWrite()>=n) Serial.write((uint8_t*)packet, n);
  if (flags & 1) {
    delay(500);
    ready = configure();
  }
}

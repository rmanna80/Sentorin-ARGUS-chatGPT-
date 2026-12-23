#pragma once
#include <stdint.h>
#include <stdio.h>

inline uint16_t crc16(const char *s) {
  uint16_t crc = 0xffff;
  while (*s) {
    crc ^= uint16_t(*s++) << 8;
    for (int i = 0; i < 8; ++i)
      crc = (crc & 0x8000) ? (crc << 1) ^ 0x1021 : crc << 1;
  }
  return crc;
}

inline int encode(char (&out)[108], uint32_t seq, uint32_t ms, uint32_t red,
                  uint32_t ir, const int axis[6], unsigned flags) {
  int n = snprintf(out, sizeof(out), "A2,%lu,%lu,%lu,%lu,%d,%d,%d,%d,%d,%d,%u",
                   (unsigned long)seq, (unsigned long)ms, (unsigned long)red,
                   (unsigned long)ir, axis[0], axis[1], axis[2], axis[3], axis[4], axis[5], flags);
  if (n < 0 || n > 99) return 0;
  snprintf(out+n, sizeof(out)-n, "*%04X\n", unsigned(crc16(out)));
  return n+6;
}

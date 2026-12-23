#include "../firmware/src/packet.h"
#include <cassert>
#include <cstring>
int main() {
  assert(crc16("123456789")==0x29b1);
  char line[108];
  const int xyz[6]={0,0,1000,0,0,0};
  for (int i=0; i<800; ++i) {
    int size = encode(line, i, i*10, 31000, 46000, xyz, 0);
    assert(size>0 && int(strlen(line))==size);
    printf("%s",line);
  }
}

"""Emit synthetic ASCII to stdout. This tool never opens a port."""

import argparse
import binascii
import math
import time


def frame(i, legacy=False, moving=False):
    ir = round(46000 + 3100 * math.sin(i * math.pi / 40))
    red = round(31000 + 2200 * math.sin(i * math.pi / 40))
    ax = round(400 * math.sin(i / 3)) if moving else 0
    if legacy:
        return f"{i * 10},{ir},{ax / 1000},0,1"
    body = f"A2,{i},{i * 10},{red},{ir},{ax},0,1000,0,0,0,0"
    return f"{body}*{binascii.crc_hqx(body.encode(), 65535):04X}"


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--samples", type=int, default=1000)
    for name in ("legacy", "motion", "realtime"):
        p.add_argument("--" + name, action="store_true")
    args = p.parse_args()
    start = time.monotonic()
    for i in range(args.samples):
        if args.realtime:
            time.sleep(max(0, start + i / 100 - time.monotonic()))
        print(frame(i, args.legacy, args.motion), flush=True)

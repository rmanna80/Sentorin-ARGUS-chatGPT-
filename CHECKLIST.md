# ARGUS development and verification

Status vocabulary — implemented (code path present), simulated (generated inputs only), fixture-tested (repeatable software checks), physical (observed on hardware), planned (open work), blocked (specific dependency). No physical checks have been signed off.

|Area|Status and evidence|
|---|---|
|Baseline|Fixture-tested original v0.1 demo, answers, JSON/CSV, fake media, withdrawal, pulse rejection and single face. Empty GitHub project, no existing commits or instructions.|
|Session logic|Fixture-tested references, retry, withdrawal, time handling and guided demo in tests/session.test.mjs and check.py.|
|Capture|Implemented media adapters and serial parser. Synthetic pulse fixture-tested. Device validation blocked on hardware.|
|Review|Fixture-tested demo, replay, raw-free JSON, CSV, print and partial live review.|
|Release|Planned Windows build, firmware verification and additional acceptance tests.|

# Performance report

26 December 2026, commit `db5e653` on `main`. Fictional data only. Ryzen 7 7445HS, 15.3 GB memory, RTX 4050 6 GB, Windows 11, **on battery**. Small samples on one computer. They do not show what the live website or a server can carry.

## CRM

Temporary in-memory database (PGlite), one computer, no network.

| Check | 1,000 leads | 5,000 leads |
|---|---:|---:|
| Start with a new database, all changes applied | 2.2 s | 2.0 s |
| Save one lead, middle of 30 | 7 ms | 6 ms |
| Import the rest, 200 at a time | 0.8 s | 3.7 s |
| Load everything, middle of 5 | 34 ms, 0.5 MB | 160 ms, 2.5 MB |
| 20 saves at the same moment, all finished | 0.24 s | 0.75 s |

No save failed. The browser loads all records and searches among them itself, so the size sent grows with every lead. **Not measured:** the live site, many users for a long time, drawing time in the browser.

**S-05:** one crafted 640 KB web page kept the server busy for 11.6 s, and one 720 KB file for 21.6 s. Nobody else is served meanwhile.

## Android, emulator, debug build

Cold start 5.1 s first, 3.0 s later. An offline note arrived about 4 s after reconnecting. A real phone and a release build were not measured.

## Voice

| Check | Today | Reported before |
|---|---|---|
| Programs ready after start | 5.1, 7.2 and 7.9 s | 5 to 12 s |
| Back after being killed | Not repeated | 33 s |
| Middle reply time, full conversations | 2.2 s, 1.4 s, 1.6 s | 0.9 to 1.5 s |
| Slowest single reply | 3.7 s | not noted |
| Interruption | 337 ms, once | 371 ms |
| One, two, three conversations at once | 1.7 to 2.6 s, 1.8 to 3.5 s, 2.9 to 4.1 s | three worked |
| Language model | 176 tokens/s read, 82 written | |
| Graphics memory | 1.6 to 2.2 GB of 6 GB | 2.2 GB |
| Processor during the load test | 20 to 70% | |

One reply of 2.6 s: pause 0.2, listening 0.26, deciding the customer finished 0.66, thinking 1.02, first sentence 0.13, speaking 0.29.

**Three conversations at once is the most that was tried, not a promised capacity**, and at three the replies are too slow for a comfortable telephone call.

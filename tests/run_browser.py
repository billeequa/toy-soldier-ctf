"""Run every Chromium suite, several sections at a time.

    python tests/run_browser.py                  everything
    python tests/run_browser.py drawing tank     only sections whose name contains a word
    python tests/run_browser.py --share 1/10     one of ten shares, for separate machines

Starts the local servers it needs on free ports. Set TOY_SOLDIER_CHROMIUM to use an
installed browser, and TOY_SOLDIER_WORKERS to change how many sections run at once.
"""

import argparse
import os
import socket
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parent.parent
# GitHub runs these as ten shares, each taking every tenth section. The first ten
# are the heaviest: drawing and the two-player tests slow each other down, so each
# gets its own machine, next to one of the lighter sections that follow.
JOBS = [
    ("drawing_smoke", "balanced"),
    ("drawing_smoke", "high"),
    ("drawing_smoke", "ultra_and_sensors"),
    ("drawing_smoke", "maps_1"),
    ("drawing_smoke", "maps_2"),
    ("drawing_smoke", "maps_3"),
    ("drawing_smoke", "maps_4"),
    ("multiplayer_browser", "dedicated_server"),
    ("multiplayer_browser", "quick_host_file"),
    ("multiplayer_browser", "quick_host_web"),
    ("gameplay_smoke", "flight_and_modes"),
    ("presentation_smoke", "audio_and_modes"),
    ("gameplay_smoke", "map_and_display"),
    ("milestone_two", "match_and_squad"),
    ("gameplay_smoke", "tank"),
    ("gameplay_smoke", "regressions_first_maps"),
    ("gameplay_smoke", "regressions_last_maps"),
    ("gameplay_smoke", "fleet_and_fpv"),
    ("gameplay_smoke", "tank_combat"),
    ("milestone_two", "balance_and_large_match"),
    ("gameplay_smoke", "infantry"),
    ("milestone_two", "layouts_and_interiors"),
]
SECTION_TIMEOUT = 240


def check_jobs_complete():
    """A section missing from JOBS would silently never run."""
    for suite in {suite for suite, _ in JOBS}:
        listed = {section for name, section in JOBS if name == suite}
        defined = set(__import__(suite).SECTIONS)
        if listed != defined:
            raise SystemExit(f"JOBS and {suite}.SECTIONS differ: {', '.join(sorted(listed ^ defined))}")


def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def wait_for(url, server):
    opener = build_opener(ProxyHandler({}))
    for _ in range(150):
        if server.poll() is not None:
            break
        try:
            opener.open(url, timeout=2).close()
            return
        except OSError:
            time.sleep(0.2)
    raise SystemExit(f"The server for {url} did not start")


def run(job, env):
    suite, section = job
    started = time.monotonic()
    try:
        result = subprocess.run([sys.executable, f"tests/{suite}.py", section], cwd=ROOT, env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=SECTION_TIMEOUT)
        passed, output = result.returncode == 0, result.stdout
    except subprocess.TimeoutExpired as error:
        output = error.stdout or b""
        output = output.decode(errors="replace") if isinstance(output, bytes) else output
        passed, output = False, output + f"\nStopped after {SECTION_TIMEOUT} s"
    return passed, output, time.monotonic() - started


def main():
    parser = argparse.ArgumentParser(description="Run the Chromium suites")
    parser.add_argument("words", nargs="*", help="only sections whose name contains one of these")
    parser.add_argument("--share", default="1/1", help="run part of the list, such as 2/10")
    options = parser.parse_args()
    share, shares = map(int, options.share.split("/"))
    if not 1 <= share <= shares:
        parser.error("--share must look like 2/10")
    check_jobs_complete()
    jobs = [job for job in JOBS if not options.words or any(word in ".".join(job) for word in options.words)]
    jobs = jobs[share - 1::shares]
    if not jobs:
        raise SystemExit("No section matches " + " ".join(options.words))
    started = time.monotonic()
    web, online = free_port(), free_port()
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "TOY_SOLDIER_PASSWORD": "local-test",
           "TOY_SOLDIER_URL": f"http://127.0.0.1:{web}/", "TOY_SOLDIER_SERVER_URL": f"http://127.0.0.1:{online}"}
    servers, failed = [], []
    try:
        quiet = {"cwd": ROOT, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
        servers.append(subprocess.Popen([sys.executable, "play.py", "--no-browser"], env={**env, "PORT": str(web)}, **quiet))
        servers.append(subprocess.Popen(["node", "server/server.js"], env={**env, "PORT": str(online)}, **quiet))
        wait_for(env["TOY_SOLDIER_URL"], servers[0])
        wait_for(env["TOY_SOLDIER_SERVER_URL"] + "/api/health", servers[1])
        # More at once than half the processors makes every section slower and some time out.
        workers = int(os.environ.get("TOY_SOLDIER_WORKERS") or max(1, min(4, (os.cpu_count() or 2) // 2)))
        with ThreadPoolExecutor(workers) as pool:
            running = {pool.submit(run, job, env): ".".join(job) for job in jobs}
            for future in as_completed(running):
                name = running[future]
                passed, output, seconds = future.result()
                print(f"{'ok' if passed else 'FAILED'} {name} ({seconds:.0f} s)\n{output.rstrip()}\n", flush=True)
                if not passed:
                    failed.append(name)
    finally:
        for server in servers:
            server.terminate()
    print(f"{len(jobs) - len(failed)} of {len(jobs)} sections passed in {time.monotonic() - started:.0f} s")
    if failed:
        raise SystemExit("Failed: " + ", ".join(failed))


if __name__ == "__main__":
    main()

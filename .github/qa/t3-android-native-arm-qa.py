import contextlib
import json
import re
import shlex
import sqlite3
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

root, adb_binary, serial, origin = sys.argv[1:]
qa = Path(root)
evidence = qa / "evidence"
package = "com.t3tools.t3code"
original = "Original T3 draft + & café ☃\nOriginal second line stays unsent."
replacement = "Replacement T3 draft literal %2F + & 🧪\nReplacement second line stays unsent."
review_title = "Linked prompt ready. Replace draft?"
phase = "initial"
proof = {"build": 846, "version": "2.5.0", "packageVersion": "0.1.90",
         "accountUsed": False, "promptSubmitted": False, "coldDispatches": {}}
scratch_code_entered = False


def adb(*command, timeout=20):
    result = subprocess.run(
        [adb_binary, "-s", serial, *command], capture_output=True, timeout=timeout
    )
    if result.returncode:
        raise RuntimeError(f"ADB failed in {phase} with exit {result.returncode}")
    return result.stdout


def shell(*command, timeout=20):
    return adb("shell", shlex.join(command), timeout=timeout)


def ui():
    try:
        shell("uiautomator", "dump", "/sdcard/t3-qa-ui.xml", timeout=10)
        return adb("exec-out", "cat", "/sdcard/t3-qa-ui.xml", timeout=5)
    except (RuntimeError, subprocess.TimeoutExpired):
        return b""


def nodes(xml):
    return [n.attrib for n in ET.fromstring(xml).iter("node")] if xml else []


def labels(xml):
    return [a.get("text") or a.get("content-desc") for a in nodes(xml)]


def visible(xml, text):
    return text in labels(xml)


def await_ui(predicate, seconds=34):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        xml = ui()
        if predicate(xml):
            return xml
        time.sleep(0.6)
    raise AssertionError(f"Expected stock UI did not appear in {phase}")


def bounds(attributes):
    positions = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", attributes["bounds"])
    assert positions, "Missing bounds"
    x1, y1, x2, y2 = map(int, positions.groups())
    assert x1 < x2 and y1 < y2
    return str((x1 + x2) // 2), str((y1 + y2) // 2)


def tap_label(xml, label):
    matches = [
        a for a in nodes(xml)
        if a.get("package") == package and label in {a.get("text"), a.get("content-desc")}
    ]
    clickable = [a for a in matches if a.get("clickable") == "true"]
    controls = clickable or matches
    assert len(controls) == 1, f"Named stock control ambiguous or absent in {phase}"
    shell("input", "tap", *bounds(controls[0]))


def screenshot(label, xml):
    (evidence / (label + ".xml")).write_bytes(xml)
    (evidence / (label + ".png")).write_bytes(adb("exec-out", "screencap", "-p"))


def checkpoint(name, **state):
    record = json.dumps({"checkpoint": name, **state}, ensure_ascii=False)
    print("::notice title=T3 Android 846::" + record.replace("%", "%25"), flush=True)


def has_editable_draft(xml, expected):
    return any(a.get("package") == package and a.get("class") == "android.widget.EditText"
               and a.get("enabled") == "true" and a.get("text") == expected for a in nodes(xml))


def replacement_review(xml):
    return foreground_is_t3() and all(visible(xml, text) for text in (review_title, "Keep mine", "Replace"))


def foreground_records():
    activities = shell("dumpsys", "activity", "activities").decode(errors="replace")
    return [
        line.strip() for line in activities.splitlines()
        if "ResumedActivity:" in line or "topResumedActivity=" in line
    ]


def foreground_is_t3():
    return any(package + "/" in row for row in foreground_records())


def first_launch_evidence(name, xml):
    # This is called only before the scratch pairing code is typed.
    with contextlib.suppress(RuntimeError, subprocess.TimeoutExpired):
        screenshot(name, xml)
    with contextlib.suppress(RuntimeError, subprocess.TimeoutExpired):
        (evidence / (name + "-activity.txt")).write_text("\n".join(foreground_records()) + "\n")
    with contextlib.suppress(RuntimeError, subprocess.TimeoutExpired):
        crash = adb("logcat", "-b", "crash", "-d", "-t", "120", timeout=10)
        (evidence / (name + "-crash.log")).write_bytes(crash)


def pairing_form(xml):
    edits = [a for a in nodes(xml)
             if a.get("package") == package and a.get("class") == "android.widget.EditText"]
    return len(edits) == 2 and visible(xml, "Address") and visible(xml, "Code")


def stock_auth_count():
    paths = list((qa / "state").rglob("statev2.sqlite"))
    assert len(paths) == 1
    with sqlite3.connect(paths[0].as_uri() + "?mode=ro", uri=True) as db:
        return db.execute("SELECT count(*) FROM auth_sessions").fetchone()[0]


def projection():
    paths = list((qa / "state").rglob("statev2.sqlite"))
    assert len(paths) == 1, "Expected one isolated backend database"
    with sqlite3.connect(paths[0].as_uri() + "?mode=ro", uri=True) as db:
        tables = [
            "orchestration_v2_projection_threads",
            "orchestration_v2_projection_runs",
            "orchestration_v2_projection_provider_sessions",
            "orchestration_v2_projection_provider_turns",
        ]
        counts = {table: db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] for table in tables}
        record = db.execute(f"SELECT thread_id, title FROM {tables[0]}").fetchall()
        assert len(record) == 1 and record[0][1] == "New thread", "Expected one idle server-bootstrap thread"
        assert list(counts.values()) == [1, 0, 0, 0], "Fixture contains a run or provider activity"
        return record[0][0], counts


def input_pairing_value(attributes, value):
    shell("input", "tap", *bounds(attributes))
    shell("input", "text", value)


def launch_arguments(verb, uri):
    return (
        *verb,
        "-a", "android.intent.action.VIEW",
        "-c", "android.intent.category.BROWSABLE",
        "-d", uri,
    )


def resolve(uri):
    # Android app-link resolution applies MATCH_DEFAULT_ONLY during actual launches.
    return shell(*launch_arguments(
        ("cmd", "package", "resolve-activity", "--brief", "--query-flags", "65536"), uri
    )).decode()


def dispatch(uri, name):
    reply = shell(*launch_arguments(("am", "start", "-W"), uri), timeout=24).decode()
    (evidence / (name + "-dispatch.txt")).write_text(reply)
    assert "Status: ok" in reply and (package + "/") in reply, "Stock intent did not launch T3 Code"
    return reply


def app_pids():
    return adb("shell", "pidof " + shlex.quote(package) + " || true").decode().strip().split()


def cold_dispatch(uri, name):
    previous = app_pids()
    assert previous, "Owned paired app was not running before the cold test"
    shell("am", "force-stop", package)
    end = time.monotonic() + 12
    while app_pids() and time.monotonic() < end:
        time.sleep(0.25)
    assert not app_pids(), "Owned app still running before stock App Link"
    fact = {"appStoppedBeforeDispatch": True}
    proof["coldDispatches"][name] = fact
    reply = dispatch(uri, name)
    launch_state = re.search(r"(?m)^LaunchState: (\w+)", reply)
    fact["androidLaunchState"] = launch_state.group(1) if launch_state else "unreported"
    current = app_pids()
    fact["newAppProcess"] = bool(current) and not set(previous).intersection(current)
    assert fact["androidLaunchState"] == "COLD" and fact["newAppProcess"], "Android did not start a new cold process"


try:
    phase = "idle thread fixture"
    thread_id, counts_before = projection()
    environment_id = (qa / "state/userdata/environment-id").read_text().strip()
    assert re.fullmatch(r"[a-f0-9-]{36}", environment_id), "Missing stock environment identity"
    builder = """
      import { getAgentLink } from './package/dist/index.js'
      const [environment, session, original, replacement] = process.argv.slice(1)
      const options = { environment, session }
      const link = prompt => {
        const actual = getAgentLink('t3-code', 'android', { ...options, prompt })
        if (!actual) throw new Error('T3 Android link is missing')
        return actual
      }
      console.log(JSON.stringify({ plain: link(), original: link(original), replacement: link(replacement) }))
    """
    links = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", builder, environment_id, thread_id, original, replacement],
        cwd=qa, timeout=10,
    ))
    for key, expected in {"plain": None, "original": original, "replacement": replacement}.items():
        link = urlsplit(links[key])
        assert (link.scheme, link.netloc) == ("t3code", "threads")
        assert [unquote(segment) for segment in link.path.strip("/").split("/")] == [environment_id, thread_id]
        assert parse_qs(link.query).get("prompt") == (None if expected is None else [expected])
    proof.update(environmentId=environment_id,
                 existingThreadId=thread_id, initialProjection=counts_before)

    phase = "stock first launch"
    launch = shell("am", "start", "-W", "-n", package + "/.MainActivity", timeout=38).decode()
    (evidence / "stock-first-launch-dispatch.txt").write_text(launch)
    assert "Status: ok" in launch and package + "/" in launch
    time.sleep(3)
    first_launch_evidence("stock-first-launch", ui())
    try:
        home = await_ui(lambda x: visible(x, "Add environment"), 46)
    except AssertionError:
        latest = ui()
        first_launch_evidence("first-launch-selector-miss", latest)
        assert foreground_is_t3(), "T3 is not the resumed activity after the first launch"
        assert not any(re.search(r"(permission|consent|terms|privacy|isn.t responding)", str(label), re.I)
                       for label in labels(latest)), "An explicit first-run gate is visible"
        route = "t3code://settings/environment-new"
        assert package + "/" in resolve(route)
        dispatch(route, "stock-add-environment-route")
        proof["pairingFormOpenedByStockRoute"] = True
    else:
        tap_label(home, "Add environment")
        proof["pairingFormOpenedByStockRoute"] = False
    phase = "stock Add environment form"
    form = await_ui(pairing_form, 35)
    first_launch_evidence("stock-pairing-form-before-typing", form)
    edits = [a for a in nodes(form) if a.get("class") == "android.widget.EditText"]
    grant = json.loads((qa / "private-pair.json").read_text())
    pair = urlsplit(grant["pairUrl"])
    assert f"{pair.scheme}://{pair.netloc}" == origin and pair.path == "/pair"
    token = (parse_qs(pair.fragment).get("token") or parse_qs(pair.query).get("token"))[0]
    assert re.fullmatch(r"[A-Za-z0-9._~-]+", token)
    scratch_code_entered = True
    input_pairing_value(edits[0], origin)
    input_pairing_value(edits[1], token)
    shell("input", "keyevent", "4")
    submit = await_ui(lambda x: any(
        a.get("content-desc") == "Add environment" and a.get("clickable") == "true"
        for a in nodes(x)
    ))
    tap_label(submit, "Add environment")
    phase = "paired home with idle thread"
    paired = await_ui(lambda x: bool(x) and stock_auth_count() == 1 and not any(
        a.get("class") == "android.widget.EditText" for a in nodes(x)
    ), 65)
    screenshot("paired-home-before-dispatch", paired)
    proof["stockLocalPairing"] = True

    phase = "stage the original unsent draft in the saved thread"
    assert package + "/" in resolve(links["original"])
    dispatch(links["original"], "original-draft")
    dialog = await_ui(lambda x: visible(x, "Prompt from a link") and visible(x, "OK"), 45)
    tap_label(dialog, "OK")
    original_ui = await_ui(lambda x: foreground_is_t3() and has_editable_draft(x, original))
    screenshot("original-unsent-draft", original_ui)
    proof["originalUri"] = links["original"]
    proof["originalDraft"] = original
    checkpoint("exact original draft in the signed editor")

    phase = "warm replacement review and Keep mine"
    assert package + "/" in resolve(links["replacement"])
    warm_process = app_pids()
    assert warm_process
    dispatch(links["replacement"], "warm-replacement-review")
    review = await_ui(replacement_review, 48)
    assert app_pids() == warm_process
    screenshot("warm-replacement-review", review)
    tap_label(review, "Keep mine")
    kept = await_ui(lambda x: not visible(x, review_title) and has_editable_draft(x, original))
    screenshot("keep-mine-original-draft", kept)
    proof["warmReplacementUri"] = links["replacement"]
    proof["keepMinePreservedExactDraft"] = True
    checkpoint("Keep mine retained the original draft")

    phase = "cold replacement review and Replace"
    cold_dispatch(links["replacement"], "cold-replacement-review")
    review = await_ui(replacement_review, 48)
    screenshot("cold-replacement-review", review)
    tap_label(review, "Replace")
    changed = await_ui(lambda x: not visible(x, review_title) and has_editable_draft(x, replacement))
    screenshot("replace-staged-new-draft", changed)
    proof["replaceStagedExactDraft"] = replacement
    checkpoint("Replace staged the exact replacement draft without sending")
    observed_thread, observed_counts = projection()
    assert observed_thread == thread_id and observed_counts == counts_before
    proof["projectionAfterBothChoices"] = observed_counts

    phase = "replacement in settled editor before ordinary backgrounding"
    settled = await_ui(lambda x: foreground_is_t3() and has_editable_draft(x, replacement)
                       and any("T3 Scratch Android QA" in (name or "") for name in labels(x))
                       and not any((name or "").startswith("Reconnecting") for name in labels(x)), 45)
    screenshot("replacement-after-reconnect", settled)
    proof["replacementRemainedAfterConnectionSettled"] = True
    shell("input", "keyevent", "KEYCODE_HOME")
    stop = time.monotonic() + 10
    while foreground_is_t3() and time.monotonic() < stop:
        time.sleep(0.3)
    assert not foreground_is_t3(), "The scratch app did not enter background before its cold restart"
    proof["backgroundedBeforeColdReopen"] = True
    time.sleep(2)

    phase = "cold reopen plain link preserves replacement"
    cold_dispatch(links["plain"], "cold-plain-thread")
    reopened = await_ui(lambda x: foreground_is_t3() and not visible(x, review_title)
                         and has_editable_draft(x, replacement), 48)
    screenshot("cold-plain-reopen-persisted-draft", reopened)
    proof["plainUri"] = links["plain"]
    proof["replacementPersistedAfterColdPlainLink"] = True

    final_thread, final_counts = projection()
    assert final_thread == thread_id and final_counts == counts_before
    proof["finalProjection"] = final_counts
    print(json.dumps(proof, ensure_ascii=False))
except Exception as error:
    # Pairing form evidence can contain the disposable code. Keep it out of uploaded files.
    if phase in {"stock first launch", "stock Add environment form"} and not scratch_code_entered:
        first_launch_evidence("first-launch-terminal", ui())
    if proof.get("stockLocalPairing"):
        with contextlib.suppress(RuntimeError, subprocess.TimeoutExpired):
            screenshot("last-safe-ui", ui())
    proof["terminalPhase"] = phase
    proof["failureType"] = type(error).__name__
    print(f"Failure phase: {phase}, {type(error).__name__}", flush=True)
    if isinstance(error, (AssertionError, RuntimeError)):
        print(str(error), flush=True)
    sys.exit(1)
finally:
    (evidence / "proof.json").write_text(json.dumps(proof, ensure_ascii=False, indent=2))

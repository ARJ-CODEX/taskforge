#!/usr/bin/env python3
"""TaskForge Android build © A.R.J — hardened shell pipeline.

Recursive class glob + compiled-vs-dex assertion, align/sign/verify/checksum
in-pipeline, runtime-only asset whitelist. Signs with the stable A.R.J key
(password via apksigner pass file only; never read or printed here).
"""
import hashlib, json, pathlib, re, shutil, subprocess, zipfile

ROOT = pathlib.Path.home() / "workspace"
APP = ROOT / "taskforge"
NB = ROOT / "native-build"
BT = NB / "toolchain/android-sdk/build-tools/35.0.0"
JAR = NB / "toolchain/android-sdk/platforms/android-35/android.jar"
JDK = NB / "toolchain/jdk21"
SIGN = ROOT / "native-signing"
EXPECTED = "9aa27638b892a5b50a9501d4039a158b54abbb75e5b633234c76dacfa7e9afdc"
VERSION = "1.0.5"
PKG = "com.arj.taskforge"

def version_code(version):
    """Derive Android versionCode from VERSION: 1.0.2 -> 10002 (H1).
    Never hardcode it separately in the manifest or assertions."""
    parts = version.split(".")
    assert len(parts) == 3 and all(x.isdigit() for x in parts), version
    major, minor, patch = (int(x) for x in parts)
    assert minor < 100 and patch < 100, version
    return major * 10000 + minor * 100 + patch

VERSION_CODE = version_code(VERSION)

def render_manifest(text, version):
    """Stamp versionName/versionCode derived from VERSION into the
    manifest text; the checked-in values must already match, so drift
    fails the build instead of shipping a stale code (H1)."""
    code = str(version_code(version))
    name_m = re.search(r'android:versionName="([^"]+)"', text)
    code_m = re.search(r'android:versionCode="(\d+)"', text)
    assert name_m and code_m, "manifest version attributes missing"
    assert name_m.group(1) == version, (name_m.group(1), version)
    assert code_m.group(1) == code, (code_m.group(1), code)
    text = re.sub(r'android:versionName="[^"]+"',
                  f'android:versionName="{version}"', text)
    text = re.sub(r'android:versionCode="\d+"',
                  f'android:versionCode="{code}"', text)
    return text

def assert_asset_hashes(stage, apk=None):
    """Staged (and shipped) assets must be byte-identical to source.
    A stale staged app.js once shipped without the export fix (C1)."""
    for name in ASSETS:
        assert sha256(stage / name) == sha256(APP / name), \
            f"staged asset differs from source: {name}"
    if apk is not None:
        with zipfile.ZipFile(apk) as z:
            for name in ASSETS:
                shipped = hashlib.sha256(z.read("assets/" + name)).hexdigest()
                assert shipped == sha256(APP / name), \
                    f"shipped asset differs from source: {name}"
import os
env = dict(os.environ, JAVA_HOME=str(JDK),
           PATH=str(JDK / "bin") + ":" + os.environ["PATH"],
           TMPDIR=str(NB / "tmp"))

ASSETS = ["index.html", "style.css", "core.js", "app.js", "guide.js",
          "locale-en.js", "manifest.webmanifest", "icon.svg", "icon-192.png",
          "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png",
          "favicon.ico", "arj-home.webp", "arj-donate.webp",
          "GUIDE.md", "LICENSE"]

def run(cmd, **kw):
    subprocess.run([str(c) for c in cmd], check=True, env=env, **kw)

def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

def dex_classes(apk):
    with zipfile.ZipFile(apk) as z:
        dex = z.read("classes.dex")
    tmp = NB / "tmp/_taskforge_classes.dex"
    tmp.parent.mkdir(exist_ok=True)
    tmp.write_bytes(dex)
    out = subprocess.run([str(BT / "dexdump"), str(tmp)], env=env,
                         capture_output=True, text=True, check=True).stdout
    return re.findall(r"Class descriptor\s+:\s+'([^']+)'", out)

def main():
    work = APP / "android" / "build"
    if work.exists():
        shutil.rmtree(work)
    stage = work / "assets"
    stage.mkdir(parents=True)
    pkg_version = json.loads((APP / "package.json").read_text())["version"]
    assert pkg_version == VERSION, (pkg_version, VERSION)
    for name in ASSETS:
        src = APP / name
        assert src.exists(), src
        shutil.copy2(src, stage / name)
    assert (stage / "index.html").exists()
    assert_asset_hashes(stage)
    manifest = work / "AndroidManifest.xml"
    manifest.write_text(render_manifest(
        (APP / "android" / "AndroidManifest.xml").read_text(), VERSION))

    run([BT / "aapt2", "compile", "--dir", APP / "android" / "res",
         "-o", work / "res.zip"])
    unsigned = work / "unsigned.apk"
    run([BT / "aapt2", "link", "-o", unsigned, "-I", JAR,
         "--manifest", manifest,
         "-A", stage, work / "res.zip"])

    classes_dir = work / "classes"
    classes_dir.mkdir()
    src_files = sorted((APP / "android" / "src").rglob("*.java"))
    assert len(src_files) >= 2, src_files
    run([JDK / "bin/javac", "-source", "8", "-target", "8",
         "-bootclasspath", JAR, "-d", classes_dir, *map(str, src_files)])
    class_files = sorted(classes_dir.rglob("*.class"))
    assert len(class_files) >= 4, class_files
    expected = {"L" + str(c.relative_to(classes_dir))[:-len(".class")] + ";"
                for c in class_files}
    run([BT / "d8", "--lib", JAR, "--output", work, *map(str, class_files)])
    with zipfile.ZipFile(unsigned, "a", zipfile.ZIP_DEFLATED) as z:
        z.write(work / "classes.dex", "classes.dex")
    in_dex = {c for c in dex_classes(unsigned)
              if c.startswith("L" + PKG.replace(".", "/") + "/")}
    # d8 may add synthetic backport helpers (e.g. try-with-resources);
    # every compiled class must be present, extras must be synthetic only.
    assert expected <= in_dex, ("dex missing", expected - in_dex)
    # Every compiled inner/anonymous class ($1..$6, NativeBridge$N) must
    # be in the dex: omitting them crashed real devices before (C1).
    inner = {c for c in expected if "$" in c}
    assert inner and inner <= in_dex, ("dex missing inner classes", inner - in_dex)
    for top in ("MainActivity", "ReminderReceiver", "BootReceiver",
                "TodayWidgetProvider", "MainActivity$NativeBridge"):
        assert f"L{PKG.replace('.', '/')}/{top};" in in_dex, top
    assert all("$$" in c for c in in_dex - expected), ("dex extra", in_dex - expected)
    expected = in_dex

    aligned = work / "aligned.apk"
    run([BT / "zipalign", "-f", "-p", "4", unsigned, aligned])
    out_dir = APP / "release"
    out_dir.mkdir(exist_ok=True)
    dest = out_dir / f"TaskForge-{VERSION}-android.apk"
    run([BT / "apksigner", "sign", "--ks", SIGN / "arj-release.keystore",
         "--ks-key-alias", "arj-release",
         "--ks-pass", f"file:{SIGN}/apksigner-pass.txt",
         "--key-pass", f"file:{SIGN}/apksigner-pass.txt",
         "--out", dest, aligned])
    v = subprocess.run([str(BT / "apksigner"), "verify", "--verbose",
                        "--print-certs", str(dest)], env=env, check=True,
                       capture_output=True, text=True).stdout
    assert "Verifies" in v
    digest = [l for l in v.splitlines()
              if "SHA-256 digest" in l][0].split(":")[-1].strip()
    assert digest == EXPECTED, digest
    run([BT / "zipalign", "-c", "-p", "4", dest])
    badging = subprocess.run([str(BT / "aapt2"), "dump", "badging", str(dest)],
                             env=env, check=True, capture_output=True,
                             text=True).stdout
    pkg_info = re.search(
        r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'",
        badging).groups()
    assert pkg_info == (PKG, str(VERSION_CODE), VERSION), pkg_info
    final_dex = {c for c in dex_classes(dest)
                 if c.startswith("L" + PKG.replace(".", "/") + "/")}
    assert final_dex == expected, (final_dex, expected)
    with zipfile.ZipFile(dest) as z:
        shipped = sorted(n[7:] for n in z.namelist()
                         if n.startswith("assets/") and not n.endswith("/"))
    assert shipped == sorted(ASSETS), shipped
    assert_asset_hashes(stage, dest)

    notes = out_dir / "RELEASE_NOTES.md"
    notes.write_text(
        f"# TaskForge {VERSION} for Android\n\n"
        "A complete offline task manager (FORGE brand).\n\n"
        "- Tasks with projects, priorities, due dates/times in English (en-US), "
        "recurrence, subtasks, archive, and plain-English quick add.\n"
        "- List, Kanban board, 14-day agenda, month calendar with "
        "drag-to-reschedule, and stats/streak views; search, filters, "
        "and sorting.\n"
        "- Labels/tags across projects with filter chips, built-in and "
        "saved smart lists, and a real Android home-screen widget "
        "(today + overdue + quick add) that never shows a stale day "
        "as today.\n"
        "- Native Android reminder notifications with in-app fallback; "
        "inexact scheduling, no exact-alarm permission.\n"
        "- Hostile-import-safe JSON backup export (Android save picker) "
        "and import; no account, no INTERNET permission, data stays on "
        "the phone.\n"
        "- Complete in-app user guide, polished FORGE design, "
        "reduced-motion support, animated hamburger drawer.\n"
        "- Hardened Android shell: predictive back, WebView lifecycle "
        "teardown, file-chooser callback cleanup, state-restore fallback, "
        "recursive dex completeness, and runtime-only asset whitelist.\n"
        "- Heavy-test hardened: capped rendering for very large lists, "
        "diff-synced reminders with no ghost alarms, focus-trapped "
        "sheets, inert closed drawer, 44 px touch targets.\n"
        "- Back law: Back on the main screen asks Stay/Exit; unsaved edits ask "
        "Discard/Keep editing instead of being lost silently.\n"
        "- Hardening: storage-full rollback with a persistent warning, corrupt-data preservation, editor edits kept through delete/archive/duplicate, reboot-safe reminders, and build-time asset verification.\n"
        "- Removed the standalone credit text from the app "
        "interface; the © A.R.J line under the A.R.J link icons remains.\n"
        "- A.R.J link icons: GitHub, apps home "
        "(https://arj-apps.pages.dev), and coffee donate "
        "(https://arj-donate.pages.dev) circular icons with the updated "
        "padded apps-home artwork and © A.R.J (no year). No Pro checkout "
        "is configured in this release, and no payment is taken in the "
        "app; the free version is complete.\n"
        "- Signed with the A.R.J Android release key. Android only.\n"
        "- Reminders are re-armed after a reboot; battery savers can "
        "still delay them, and a force-stopped app stays silent until "
        "it is opened again.\n")
    sums = out_dir / "SHA256SUMS"
    sums.write_text("".join(
        f"{sha256(out_dir / name)}  {name}\n"
        for name in (dest.name, "RELEASE_NOTES.md")))
    subprocess.run(["sha256sum", "-c", "SHA256SUMS"], cwd=out_dir,
                   check=True, capture_output=True, text=True)
    print(f"OK {dest} bytes={dest.stat().st_size} sha256={sha256(dest)} "
          f"pkg={pkg_info} dex={sorted(final_dex)} assets={len(shipped)}")

if __name__ == "__main__":
    main()

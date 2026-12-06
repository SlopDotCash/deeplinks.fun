import json
import re
import sys
from pathlib import Path
from xml.etree import ElementTree

PACKAGE = "com.openai.chatgpt"
GUEST = ("Continue without logging in", "Skip")
MARKER = "inclusion exclusion proof"

root = ElementTree.parse(Path(sys.argv[1])).getroot()
nodes = list(root.iter("node"))
app_nodes = [
    node for node in nodes
    if node.get("package") == PACKAGE and node.get("visible-to-user", "true") == "true"
]
labels = {
    " ".join(node.get(key, "").split())
    for node in app_nodes
    for key in ("text", "content-desc")
}
normalized = {label.casefold() for label in labels}
all_text = " ".join(normalized)
terms_gate = (
    {"terms of service", "accept terms", "agree and continue", "privacy notice"} & normalized
    or "by continuing, you agree" in all_text
    or "by continuing you agree" in all_text
)
permission_gate = any(node.get("package", "").endswith(".permissioncontroller") for node in nodes)
permission_gate = permission_gate or bool(
    normalized & {"allow access", "allow permissions", "enable notifications", "grant permission"}
)
sign_in_controls = bool(
    normalized & {
        "continue with google", "log in another way", "log in or sign up", "log in",
        "sign in", "sign up", "continue with apple",
    }
)
candidates = []
if app_nodes and not terms_gate and not permission_gate:
    for label in GUEST:
        for node in app_nodes:
            if node.get("enabled") != "true" or node.get("text") != label:
                continue
            bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
            if bounds:
                left, top, right, bottom = map(int, bounds.groups())
                if 0 <= left < right <= 540 and 0 <= top < bottom <= 1200:
                    candidates.append({"label": label, "x": (left + right) // 2, "y": (top + bottom) // 2})

result = {
    "chatgptUiOwner": bool(app_nodes),
    "termsGate": bool(terms_gate),
    "permissionGate": permission_gate,
    "signInControlsVisible": sign_in_controls,
    "guestChoice": candidates[0] if len(candidates) == 1 else None,
    "welcomeVisible": "welcome to chatgpt" in normalized,
    "nativeChatComposer": any(
        node.get("class", "").endswith("EditText")
        for node in app_nodes
    ),
    "publicShareTitleVisible": MARKER in all_text,
    "codexLabelVisible": "codex" in normalized,
    "codexGateVisible": any(
        "codex" in label and any(word in label for word in ("log in", "sign in", "not available", "requires", "get started"))
        for label in normalized
    ),
    "networkError": any("network error" in label for label in normalized),
}
print(json.dumps(result))

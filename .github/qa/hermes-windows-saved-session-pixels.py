import json
import re
import sys

from rapidocr_onnxruntime import RapidOCR


def comparable(value):
    return re.sub(r"[^a-z0-9]", "", value.casefold())


rows, _ = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)(sys.argv[1])
text = comparable(" ".join(item[1] for item in (rows or [])))
choose_later = comparable("I'll choose a provider later") in text
setup = choose_later or any(
    comparable(title) in text
    for title in ("Let's get you setup with Hermes Agent", "Connect a model provider to start chatting")
)
has_target = comparable(sys.argv[2]) in text if len(sys.argv) > 2 else False
has_control = comparable(sys.argv[3]) in text if len(sys.argv) > 3 else False
print(json.dumps({
    "setupVisible": setup,
    "optionalDismissalTextVisible": choose_later,
    "anyText": bool(text),
    "targetMarkerVisible": has_target,
    "alternateMarkerVisible": has_control,
}))

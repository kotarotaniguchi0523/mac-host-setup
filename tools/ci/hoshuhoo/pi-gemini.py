"""Adapt the pinned gh-aw provider to Pi 1.6.1's Gemini event stream (#93)."""
from hashlib import sha256
from pathlib import Path
import sys

provider = Path(sys.argv[1])
source = provider.read_bytes()
# github/gh-aw-actions/setup v1.4.8, setup/js/pi_provider.cjs. Review on upgrade.
if sha256(source).hexdigest() != "78b44255da289996479e50d389745abc600e3a55dfa25ba5cdfa2bf9c2bfa870":
    raise SystemExit("Unexpected Pi provider: review the Gemini response workaround")

# google-generative-ai calls onPayload but not onResponse. Count only a
# completed assistant reply for the current request, never a tool result,
# a partial turn, or a request with an explicit HTTP status.
marker = b'    const message = event && event.message;\n'
if source.count(marker) != 1:
    raise SystemExit("Expected one Pi message_end hook")
provider.write_bytes(source.replace(marker, marker + b"""    if (lastProviderRequest?.api === "google-generative-ai" && lastProviderResponse === null &&
        message?.role === "assistant" && message.provider === "aw-gateway" &&
        message.api === lastProviderRequest.api && message.stopReason === "stop" && !message.errorMessage) {
      successfulProviderResponseCount += 1;
      log("Gemini completed without an HTTP response hook (message_end)");
    }
"""))

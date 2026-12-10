"""Compile the two gh-aw sources and wire their built-in Gemini key inputs to OIDC."""
import re
import subprocess
from pathlib import Path
from textwrap import indent

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ("deps-agent", "ci-healer")
KEY = "${{ secrets.GEMINI_API_KEY }}"
OUTPUT = "${{ steps.infisical.outputs.key }}"


def wire_credentials(yaml):
    # Preserve gh-aw's comments, quoting, manifest and frontmatter hash. Fail
    # closed if a compiler change moves a credential to a different job.
    jobs = re.split(r"(?=^  [\w-]+:\n    name: )", yaml, flags=re.MULTILINE)
    expected = {"activation", "agent", "detection"}
    wired = set()
    script = Path(__file__).with_name("gemini-key.js").read_text()
    action = re.search(r"uses: (actions/github-script@[a-f0-9]{40} # v[\d.]+)", yaml)[1]
    for index, job in enumerate(jobs):
        if KEY not in job:
            continue
        name = job.split(":", 1)[0].strip()
        if name not in expected or job.count("\n    steps:\n") != 1:
            raise ValueError(f"Unexpected Gemini credential use in {name}")
        header, steps = job.split("\n    steps:\n")
        if KEY in header or "\n    permissions:\n" not in header:
            raise ValueError(f"Unexpected job structure in {name}")
        if "\n      id-token: write" not in header:
            header = header.replace("\n    permissions:\n", "\n    permissions:\n      id-token: write\n")
        guard = ""
        if name == "detection":
            # Fetch only after the detector decides to run.
            guard = "        if: always() && steps.detection_guard.outputs.run_detection == 'true'\n"
        step = (
            "      - name: Read Gemini API key from Infisical\n"
            "        id: infisical\n" + guard +
            f"        uses: {action}\n"
            "        env:\n"
            "          IDENTITY_ID: ${{ vars.INFISICAL_IDENTITY_ID }}\n"
            "          PROJECT_ID: ${{ vars.INFISICAL_PROJECT_ID }}\n"
            "        with:\n"
            "          script: |\n" + indent(script, "            ")
        )
        offset = steps.rindex("      - name:", 0, steps.index(KEY))
        steps = steps[:offset] + step + steps[offset:].replace(KEY, OUTPUT)
        jobs[index] = header + "\n    steps:\n" + steps
        wired.add(name)
    if wired != expected:
        raise ValueError(f"Expected Gemini credentials in {expected}, found {wired}")
    return "".join(jobs)


if __name__ == "__main__":
    subprocess.run(["gh-aw", "compile", "--no-check-update", *WORKFLOWS], cwd=ROOT, check=True)
    for workflow in WORKFLOWS:
        path = ROOT / ".github/workflows" / (workflow + ".lock.yml")
        path.write_text(wire_credentials(path.read_text()))

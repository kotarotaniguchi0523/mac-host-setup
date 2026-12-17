"""Compile the two gh-aw sources and wire their built-in Gemini key inputs to OIDC."""
import re
import subprocess
from pathlib import Path
from textwrap import indent

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ("deps-agent", "ci-healer")
KEY = "${{ secrets.GEMINI_API_KEY }}"
OUTPUT = "${{ steps.infisical.outputs.key }}"
# The Pi engine checks in activation that the key is set. Wiring Infisical there
# would hand the key and an OIDC token to one more job just for that check, so
# the step is dropped: the agent job's Infisical step fails closed on its own.
SECRET_CHECK = (
    "      - name: Validate GEMINI_API_KEY secret\n"
    "        id: validate-secret\n"
    '        run: bash "${RUNNER_TEMP}/gh-aw/actions/validate_multi_secret.sh" GEMINI_API_KEY Pi https://github.github.com/gh-aw/engines/pi/\n'
    "        env:\n"
    f"          GEMINI_API_KEY: {KEY}\n"
)


def wire_credentials(yaml):
    # Preserve gh-aw's comments, quoting, manifest and frontmatter hash. Fail
    # closed if a compiler change moves a credential to a different job.
    if yaml.count(SECRET_CHECK) != 1:
        raise ValueError("Expected exactly one Gemini secret check in activation")
    yaml = yaml.replace(SECRET_CHECK, "")
    jobs = re.split(r"(?=^  [\w-]+:\n    name: )", yaml, flags=re.MULTILINE)
    # The key is read only where Gemini is called: the Pi agent and the
    # Copilot BYOK threat detector.
    expected = {"agent", "detection"}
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
        compiled = wire_credentials(path.read_text())
        # Embed the adapter in the protected workflow, outside the checkout.
        marker = "      - name: Execute Pi CLI\n"
        adapter = Path(__file__).with_name("pi-gemini.py").read_text()
        if compiled.count(marker) != 1 or compiled.count('"${RUNNER_TEMP}/gh-aw/actions/pi_provider.cjs"') != 1 or "${{" in adapter:
            raise ValueError("Unexpected Pi provider wiring")
        step = (
            "      - name: Recognize completed Gemini responses in gh-aw v1.4.8\n"
            "        run: |\n"
            "          python3 -I - \"${RUNNER_TEMP}/gh-aw/actions/pi_provider.cjs\" <<'PY'\n"
            + indent(adapter, "          ") + "          PY\n"
        )
        compiled = compiled.replace(marker, step + marker)
        if workflow == "ci-healer":
            marker = "            const { main } = require(path.join(actionsDir, 'process_safe_outputs.cjs'));"
            env = "          GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG:"
            if compiled.count(marker) != 1 or compiled.count(env) != 1:
                raise ValueError("Expected exactly one safe-output handler")
            guard = Path(__file__).with_name("repair-target.js").read_text()
            compiled = compiled.replace(marker, indent(guard, "            ") + marker)
            compiled = compiled.replace(env, "          REPAIR_APP_SLUG: ${{ steps.safe-outputs-app-token.outputs.app-slug }}\n" + env)
            # The agent job can mint the OIDC token Infisical accepts, so it must
            # run only code from the lock file, which the agent's App token (no
            # `workflows` permission) cannot change. A repo script would be
            # changeable through an auto-merged PR the agent pushed to.
            run = "        run: bash tools/ci/hoshuhoo/ci-logs.sh\n"
            logs = Path(__file__).with_name("ci-logs.sh").read_text()
            if compiled.count(run) != 1 or "${{" in logs:
                raise ValueError("Expected exactly one ci-logs step and no expressions in ci-logs.sh")
            compiled = compiled.replace(run, "        run: |\n" + indent(logs, "          "))
        if re.search(r"run: (bash |\./)?tools/", compiled):
            raise ValueError(f"{workflow} runs a repository script; inline it")
        path.write_text(compiled)

#!/usr/bin/env bash
# The body of action.yml. Reads its settings from the environment, so nothing a pull request can
# influence is ever pasted into a shell command.
set -euo pipefail
work=$(mktemp -d "${RUNNER_TEMP:-/tmp}/hemostat.XXXXXX")

if [ -z "${HEMOSTAT:-}" ]; then
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) name=hemostat-linux-x86_64 ;;
    Darwin-arm64) name=hemostat-macos-arm64 ;;
    *) echo "::error::hemostat has no release for $(uname -s) $(uname -m)"; exit 2 ;;
  esac
  from="https://github.com/$REPOSITORY/releases/download/$VERSION"
  curl -fsSL --retry 3 -o "$work/$name.tar.gz" "$from/$name.tar.gz"
  curl -fsSL --retry 3 -o "$work/SHA256SUMS.txt" "$from/SHA256SUMS.txt"
  sum=$(command -v sha256sum || echo "shasum -a 256")
  (cd "$work" && grep " $name.tar.gz\$" SHA256SUMS.txt | $sum -c -)
  tar -xzf "$work/$name.tar.gz" -C "$work"
  HEMOSTAT="$work/$name/hemostat"
fi

# Any answer will do; only a refused connection means the target is not up yet.
for ((i = 0; ; i++)); do
  curl -s -o /dev/null --max-time 5 "$TARGET" && break
  if ((i >= ${WAIT_SECONDS:-60})); then echo "::error::nothing answers at $TARGET"; exit 2; fi
  sleep 1
done

report="$work/diff_report.jsonl"
args=(replay "$TRACE" --target "$TARGET" --out "$report")
[ -z "${IGNORE_FIELDS:-}" ] || args+=(--ignore-fields "$IGNORE_FIELDS")
if [ -n "${MAX_LATENCY_RATIO:-}" ]; then args+=(--max-latency-ratio "$MAX_LATENCY_RATIO"); else args+=(--no-latency); fi
while IFS= read -r line; do [ -z "$line" ] || args+=(--header "$line"); done <<< "${HEADERS:-}"

code=0
"$HEMOSTAT" "${args[@]}" > "$work/report.txt" || code=$?
cat "$work/report.txt"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ] && [ "$code" -le 1 ]; then
  {
    if [ "$code" = 0 ]; then echo "### Hemostat: no differences"; else echo "### Hemostat: behaviour changed"; fi
    # Indented, not fenced: recorded text cannot close an indented block.
    echo; head -c 60000 "$work/report.txt" | sed 's/^/    /'
  } >> "$GITHUB_STEP_SUMMARY"
fi
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  [ ! -f "$report" ] || echo "report=$report" >> "$GITHUB_OUTPUT"
  echo "changed=$([ "$code" = 1 ] && echo true || echo false)" >> "$GITHUB_OUTPUT"
fi
if [ "$code" = 1 ]; then
  if [ "${FAIL_ON_DIFFERENCE:-true}" != true ]; then exit 0; fi
  echo "::error::this build answers recorded traffic differently; see the job summary"
fi
exit "$code"

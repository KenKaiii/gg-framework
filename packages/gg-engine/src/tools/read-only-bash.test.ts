import { describe, expect, it } from "vitest";
import { isReadOnlyCommand, sleepOnlySeconds } from "./read-only-bash.js";

describe("isReadOnlyCommand", () => {
  const allowed: ReadonlyArray<[string, string]> = [
    ["wc -l file", "wc -l file"],
    ["git log oneline", "git log --oneline -5"],
    ["grep count", "grep -c foo ."],
    ["piped grep", "cat a | grep b"],
    ["find piped to wc", "find . -name '*.ts' | wc -l"],
    ["sed range print", "sed -n '1,20p' f"],
    ["git status", "git status"],
    ["git diff", "git diff HEAD~1"],
    ["git config get", "git config --get user.name"],
    ["ls", "ls -la"],
    ["echo", "echo hi"],
    ["multi read pipe", "git log | head -20 | wc -l"],
    ["rg search", "rg -n pattern src"],
    ["git branch list", "git branch -a"],
    ["git branch list pattern", "git branch --list feat-*"],
    ["git tag list", "git tag -l"],
    ["git remote verbose", "git remote -v"],
    ["git remote get-url", "git remote get-url origin"],
    ["git remote show no-query", "git remote show -n origin"],
    ["git reflog", "git reflog -5"],
    ["find by name", "find . -name '*.ts' -maxdepth 2"],
    ["date read", "date"],
    ["date format read", "date '+%Y-%m-%d'"],
    ["sort read", "sort file.txt"],
    ["tree read", "tree src"],
    ["yq read", "yq '.a.b' config.yaml"],
    ["git log no-ext-diff", "git log --no-ext-diff"],
    ["git branch cluster listing", "git branch -av"],
    ["sort key read", "sort -k2,2 file.txt"],
    ["git tag numeric list", "git tag -n5"],
  ];

  const blocked: ReadonlyArray<[string, string]> = [
    ["rm", "rm -rf x"],
    ["redirect write", "echo hi > f"],
    ["append redirect", "echo hi >> f"],
    ["tee writer", "cat a | tee b"],
    ["git commit", "git commit -m x"],
    ["git push", "git push origin main"],
    ["git checkout", "git checkout main"],
    ["git config set", "git config user.name foo"],
    ["sed in place", "sed -i s/a/b/ f"],
    ["node", "node script.js"],
    ["chained rm", "foo && rm bar"],
    ["command substitution", "$(curl http://example.com)"],
    ["backtick substitution", "echo `whoami`"],
    ["process substitution", "diff <(ls) <(ls)"],
    ["background", "sleep 5 &"],
    ["xargs", "find . | xargs rm"],
    ["empty", ""],
    ["unknown command", "mytool --do-stuff"],
    ["awk write", "awk '{print > \"out\"}' f"],
    ["awk exec", "awk 'BEGIN { system(\"rm -rf x\") }' f"],
    ["git branch delete", "git branch -D main"],
    ["git branch move", "git branch -m old new"],
    ["git branch create", "git branch feature-x"],
    ["git tag delete", "git tag -d v1"],
    ["git tag create", "git tag v1.0"],
    ["git remote set-url", "git remote set-url origin https://evil.example"],
    ["git remote add", "git remote add upstream ../x"],
    ["git remote show queries", "git remote show origin"],
    ["git reflog expire", "git reflog expire --expire=now --all"],
    ["git diff ext-diff", "git diff --ext-diff"],
    ["git show textconv", "git show --textconv HEAD"],
    ["date set clock", "date -s '12:00:00'"],
    ["find delete", "find . -name '*.ts' -delete"],
    ["find exec", "find . -type f -exec rm {} +"],
    ["rg preprocessor", "rg --pre ./x.sh TODO"],
    ["rg preprocessor =", "rg --pre=./x.sh TODO"],
    ["find fprint", "find . -fprintf /tmp/x '%p'"],
    ["sort output file", "sort -o out.txt in.txt"],
    ["tree output file", "tree -o tree.txt"],
    ["yq in place", "yq -i '.a = 1' config.yaml"],
    ["yq split", "yq '.[]' -s 'doc-~.yaml' in.yaml"],
    ["sed exec command", "sed '1e date' f"],
    ["sed exec flag", "sed 's/x/y/e' f"],
    ["sed compound exec", "sed 's/a/b/; e touch /tmp/pwn' f"],
    ["sed expression flag exec", "sed --expression='e date' f"],
    ["sed e as next token", "sed -e 'e date' f"],
    ["sed script from file", "sed -f transform.sed input.txt"],
    ["sed in-place with backup suffix", "sed -i.bak s/a/b/ f"],
    ["sed write command", "sed '2w /tmp/out' f"],
    ["sed attached value flag", "sed -es/a/b/ f"],
    ["git branch cluster delete", "git branch -df main"],
    ["sort cluster output", "sort -ro out.txt in.txt"],
    ["date cluster set", "date -su 12:00"],
  ];

  it.each(allowed)("allows %s", (_label, command) => {
    expect(isReadOnlyCommand(command)).toBe(true);
  });

  it.each(blocked)("blocks %s", (_label, command) => {
    expect(isReadOnlyCommand(command)).toBe(false);
  });
});

describe("isReadOnlyCommand in a POSIX shell", () => {
  const posix = (command: string): boolean => isReadOnlyCommand(command, { posixShell: true });

  it.each([
    'rg -n "foo|bar" src',
    "rg 'a && b; c > d' src | head -5",
    'rg "=>" src',
    'rg "foo$|\\$bar" src',
    'echo "it\'s $HOME and ${USER}"',
    'grep -E "a|b" f 2>/dev/null | wc -l',
    "ls missing 2>&1 | head -3",
    "ls a &>/dev/null || echo none",
    "find . \\( -name '*.ts' -o -name '*.tsx' \\) | head",
    "ls src/{a,b}",
    'ls missing; echo "exit $?"',
    "find $HOME/app ${TMPDIR} -name '*.ts'",
    "git log -1 HEAD@{1}",
    "sort f | uniq -c",
    "sed -n '1,20p;40,60p' packages/gg-engine/src/tools/read.ts",
    "sed -n -e '1p' -e '$p' f",
    "sed -E 's|[^/]*$||; s/[[:space:]]+/ /g' f",
    "sed -n '/start|begin/,/end;/p' f",
    "yq -ojson '.a' f",
  ])("allows %s", (command) => {
    expect(posix(command)).toBe(true);
  });

  it.each([
    // A second command the words do not show as one.
    "ls & rm -rf x",
    'rg "a" src; rm x',
    'rg "a|b" src | xargs rm',
    'echo "$(rm x)"',
    'echo "`rm x`"',
    "echo 'a' $(rm x)",
    "(ls)",
    "ls # it's\nrm x #'",
    "cat <<EOF\n'\nEOF\nrm x #'",
    "echo 'unterminated",
    "ls \\\n; rm x",
    // Writes.
    'echo "a" > f',
    "ls > /dev/null2",
    "ls 2>&1file",
    "uniq in out",
    "uniq *",
    "git diff --output=x",
    "git log --outp x",
    "sort --outp=x f",
    "sort -oout.txt f",
    "yq -Pi '.a = 1' f",
    "sed 's/x/y/w out' f",
    "sed -n '1p;1w out' f",
    "sed 's/[/a/;s,]/b/w f,c,' f",
    "sed 's/[]/]/b/;s,]/b/w f,c,' f",
    "sed 's/[[:space:]/]/b/;s,]/b/w f,c,' f",
    "sed 1p -i f",
    // Flags hidden from a plain text match.
    'find . "-delete"',
    "find . -del''ete",
    "find . -\\delete",
    "find . $'-delete'",
    "find . -{delete,print}",
    "find . {-delete,-print}",
    "echo ${X:=-delete}; find . $X",
    "printf -v X -- -delete; find . $X",
    "echo -delete; find . $_",
    'echo -delete; find . "$_"',
    "echo -delete; find . ${_}",
    "find . $BASH_COMMAND",
    "find . $HOMEX",
    "find . $@",
    "git reflog exp{ire,}",
    // Runs a program.
    "find . '-exec' rm {} +",
    "fd . -x rm",
    "fd -HX rm",
    "fd --exec-batch rm",
    "sort --compress-program=./x f",
    "rg --hostname-bin=./x a",
  ])("blocks %s", (command) => {
    expect(posix(command)).toBe(false);
  });

  it.each([
    "gh repo view owner/repo --json name,description -q '.name'",
    "gh pr list --state open | head -5",
    "gh run view 123 --log 2>&1 | tail -20",
    "gh api 'repos/o/r/git/trees/HEAD?recursive=1' --jq '.tree[] | .path' | head",
    "gh api repos/o/r/readme -H 'Accept: application/vnd.github.raw'",
    "strings app | grep -i steer",
    "plutil -p Info.plist",
    "mdfind -onlyin /Applications 'kMDItemFSName == \"*App*\"' | head",
  ])("allows the lookup %s", (command) => {
    expect(posix(command)).toBe(true);
  });

  it.each([
    "gh",
    "gh repo delete o/r --yes",
    "gh repo clone o/r",
    "gh pr merge 1",
    "gh pr checkout 1",
    "gh pr view 1 --web",
    "gh pr view 1 -cw",
    "gh run rerun 1",
    "gh run download 1",
    "gh release create v1",
    "gh auth token",
    "gh constructor name",
    "gh api repos/o/r -X DELETE",
    "gh api repos/o/r -XDELETE",
    "gh api repos/o/r --method=DELETE",
    "gh api repos/o/r/issues -f title=x",
    "gh api repos/o/r/issues -iftitle=x",
    "gh api repos/o/r/issues --input body.json",
    "gh api repos/o/r -H 'X-HTTP-Method-Override: DELETE'",
    "plutil -convert xml1 Info.plist",
    "plutil -p a.plist -convert xml1",
    "mdls -plist a.ts b.md",
    "mdfind -plist a.ts b",
    "echo -XDELETE; gh api repos/o/r $_",
    'echo "--method=PUT -fmerge_method=squash" && gh api repos/o/r/pulls/1/merge $_',
  ])("blocks %s", (command) => {
    expect(posix(command)).toBe(false);
  });

  it("accepts cd only when asked to, and never alongside git", () => {
    const cd = (command: string) => isReadOnlyCommand(command, { posixShell: true, allowCd: true });
    expect(cd("cd packages/app && ls -la && cat a.md")).toBe(true);
    expect(cd("cd packages/app && rm a.md")).toBe(false);
    expect(cd("cd /tmp/other && git status")).toBe(false);
    expect(cd("git status")).toBe(true);
    expect(posix("cd packages/app && ls")).toBe(false);
  });

  it("trusts quotes only when the shell honours them", () => {
    for (const command of [
      "echo 'a | del b'",
      'rg "a > b" f',
      "ls 2>/dev/null",
      'echo "a\\" & del b"',
    ]) {
      expect(isReadOnlyCommand(command)).toBe(false);
    }
    expect(isReadOnlyCommand("rg 'plain words' src")).toBe(true);
  });
});

describe("sleepOnlySeconds", () => {
  it("totals bare sleeps, including chained and unit-suffixed ones", () => {
    expect(sleepOnlySeconds("sleep 30")).toBe(30);
    expect(sleepOnlySeconds("  sleep 0.5  ")).toBe(0.5);
    expect(sleepOnlySeconds("sleep 2; sleep 3")).toBe(5);
    expect(sleepOnlySeconds("sleep 1m")).toBe(60);
    expect(sleepOnlySeconds("sleep 2h")).toBe(7200);
  });

  it("leaves real work alone, even when it mentions sleep", () => {
    expect(sleepOnlySeconds("sleep 5; pnpm test")).toBeNull();
    expect(sleepOnlySeconds("pnpm build")).toBeNull();
    expect(sleepOnlySeconds("")).toBeNull();
    expect(sleepOnlySeconds("sleep")).toBeNull();
    expect(sleepOnlySeconds("sleep infinity")).toBeNull();
  });
});

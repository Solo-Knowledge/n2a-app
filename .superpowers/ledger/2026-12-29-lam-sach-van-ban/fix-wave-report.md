# Fix wave report
1. rac cut: cutRegex strips trailing [.!?…] from the pattern and allows them before $; new cutSuffix (rules.ts) shortens a glued phrase to the end that a cut matches in cleanText(raw); scanWith applies it. Tests in rules.test.ts, text-rules.test.ts.
3. fixRequest uses fitsExact (exported); falls back to thay. Test in view.test.ts.
2. IssueGroup.places carry their own phrase; fixIssueHere uses place.phrase. Test added.
Also: controller indent, groupId without NUL (datalist id by index), drafts pruned after reload and dirty counts only live groups.

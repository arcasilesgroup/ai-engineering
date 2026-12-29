# Code

- `build.warnings-as-errors`: The build fails on a compiler, linter or type checker warning. Source: NIST SSDF 1.1 practice PW.6.2.
- `build.settings-protected`: An agent does not weaken a compiler, linter or build setting. Source: house rule: a weaker setting lets every later defect through.
- `architecture.dependency-rules`: Code depends only on the layers its project declares it may depend on. Source: house rule: an undeclared dependency turns two layers into one.
- `quality.tests`: The tests pass, changed lines are covered to the project's floor and no assertion is weakened. Source: NIST SSDF 1.1 practice PW.8.2; Commission Implementing Regulation (EU) 2024/2690 Annex point 6.4.2; ENISA Technical Implementation Guidance mapping table v1.2 A.8.32.
- `quality.static-analysis`: Static analysis of the source reports no error. Source: NIST SSDF 1.1 practice PW.7.2; Commission Implementing Regulation (EU) 2024/2690 Annex point 6.5.2; ENISA Technical Implementation Guidance mapping table v1.2 A.8.29.
- `quality.test-first`: A change to tested source code adds or changes a test. Source: house rule: a test written first proves the change does what was asked.
- `style.no-generic-names`: A name says what the value is for; placeholders such as data, temp and helper are refused. Source: house rule: a generic name makes the reader open the definition.
- `style.boolean-prefix`: A boolean starts with is, has, can or should, and a limit starts with min or max. Source: house rule: the prefix tells a reader the type without the declaration.
- `style.positive-conditions`: A condition with two branches tests the positive case. Source: house rule: a negated test is read twice.
- `style.max-nesting`: Control flow stays flat, with early returns in place of nested blocks. Source: house rule: each nested level is one more thing to remember.
- `style.function-size`: A function is short enough to do one job. Source: house rule: a long function hides a second job.
- `style.no-dead-code`: Code, exports and dependencies that nothing uses are removed. Source: house rule: unused code is still read, tested and patched.
- `style.no-duplication`: The same logic is written once. Source: house rule: a fix made in one copy leaves the other broken.
- `conformance.traceability`: Each blocking requirement has a test, and each test, changed file and public command belongs to a requirement. Source: house rule: a requirement nobody tests is a wish. Check, on a schedule, not by your task: `ai-eng check run conformance.traceability`.
- `conformance.decisions`: No change contradicts a recorded design decision. Source: house rule: a decision is changed in the open, not by a commit.
- `conformance.drift`: The design document and the code describe the same commands, schemas and rules. Source: house rule: a design that disagrees with the code misleads both readers.

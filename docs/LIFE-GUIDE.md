# Life guides: job-loss prototype

This isolated experiment explores the direction of helping people navigate public services around a life event. It does not replace the NYC career pilot or authorize publication. The current guide is an early, English-language starting point for job loss or reduced work, not a completed global benefits service.

## Coverage and data flow

The visitor selects a country, an optional state, province, or nation, and optional topics. The browser combines reviewed country-wide links with only the selected region's reviewed links. Restricted UK guidance is limited to its specified nations. A visitor who chooses an unlisted region sees only applicable national starting points and an explicit coverage notice. The United States guide explains that unemployment claims generally depend on where a person worked.

The first set includes 15 countries and 22 selected states, provinces, nations, or local regions. Coverage is uneven: some countries have only one national link and no local guidance. The [source register](LIFE-GUIDE-SOURCES.md) records the current scope, agency, source language, and retrieval status. No source has been independently approved by a local policy or legal specialist; no participant outcome has been reported. Government sources make the actual eligibility and application decisions.

Each link includes a short suggested checklist and a direct link to the relevant official site. Some checklists are source-specific; the remainder guide a person to check the agency's own instructions. The guide does not calculate benefit amounts, infer eligibility, submit an application, estimate deadlines, or collect identity documents.

## Privacy and recovery

The browser stores the selected country, region, topic filters and checked steps under the separate `globalgov.life-guide.v2` key. It does not ask for names, income, identification numbers or documents, and the guide makes no background network requests. These choices may reveal personal circumstances to someone using the same browser; browser storage is not encrypted and clearing site data can remove it. Data are not included in public-source checkpoints and do not sync between devices.

Unrecognized or unreadable local data are left untouched; the guide continues for the current session. A storage event or a different stored value stops writes from an older tab. This comparison reduces accidental overwrites but is not an atomic cross-tab lock. The existing career and pilot storage keys are separate and unchanged.

The site build and preview packager include all guide assets. A new candidate must contain and verify those assets. A rollback remains compatible with an earlier preview that has none of the guide files; a partially present guide is rejected. These are automated tests using a simulated provider, not a live cloud deployment or recovery drill. An older accepted site without guide assets remains eligible for checkpoint export; a new restore rebuilds the guide from the current code.

## Source review and change checking

The source register distinguishes pages opened by the research service from pages whose official search result was readable but whose page could not be opened by that service. The latter are explicitly labeled “Page access not verified” in the guide. Dates record when information was reviewed, not a guarantee of current rules or link availability. A review-due warning appears after 60 days; the visitor should always use the official page to confirm current details.

The manual source checker compares a single known source's bounded response with an operator-provided baseline. Before using it, review that source's access terms and robots policy, then invoke `node scripts/check-life-source.mjs --source SOURCE_ID --access-reviewed` to produce an initial evidence record. Compare later with `--baseline PATH_TO_EVIDENCE_JSON`. The first observation or any changed hash returns a nonzero status for review; errors cannot be described as unchanged. The output is evidence only: a raw page hash can change for layout or other reasons, the baseline is never overwritten, and no guide content is published automatically. No live baseline, recurring monitor, or alert delivery has been activated.

## Validation and release gates

Run `npm test` and `npm run build`. The tests cover location scoping, UK nation boundaries, topic filters, browser-local state, source-check failure paths, checkpoint compatibility, and simulated preview verification and rollback. Real-device mobile accessibility, policy-content review, live source-check permissions, a hosted deployment, and a real cloud rollback remain open. Before any staging release, use the protected environment and complete the independent-backup and publication safeguards in [the automation runbook](AUTOMATION-RUNBOOK.md).

On 2 December 2026, desktop Chrome was used to inspect the guide in embedded viewports of 320, 375, 414 and 768 CSS pixels. Checks covered reflow, selected regional results, checklist persistence, keyboard operation of a checklist, and the visible unverified-source warning. This is not a physical-device test or a complete accessibility audit.

The suggested research test is to ask a small group of real participants to complete equivalent tasks using this guide and the existing official alternatives. Measure task completion, errors, whether help was needed, and source comprehension; do not claim a market result from code tests or fabricated sessions.
The interface is currently in English; official links may open in other languages. Test whether participants can understand the source language and complete the task in their location before expanding or promoting coverage.

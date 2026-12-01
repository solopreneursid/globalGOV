# Market decision: focus on the NYC pilot

Research checked 2 December 2026. Decision: **continue with NYC jobseekers for the next user test; do not expand country coverage yet**. The founder can reach this audience, and the prototype already has one attributable NYC source. This is a feasible test audience, not evidence that NYC is the best commercial market.

## Evidence and limitations

- NYC's [official job search](https://cityjobs.nyc.gov/jobs) is the baseline. It already lists opportunities and detailed requirements, so merely reproducing listings is not a demonstrated advantage. Public jobseeker discussions mention uncertainty about qualification requirements and application progress, for example [this discussion](https://www.reddit.com/r/newyorkcity/comments/1cgenct). Individual posts are anecdotes, not representative demand measurements.
- France's [official Choisir le service public dataset](https://www.data.gouv.fr/datasets/les-offres-diffusees-sur-choisir-le-service-public) is updated weekly, published under Open Licence 2.0 and had a roughly 145 MB current CSV when checked. Its source includes direct and partner listings. Ingestion needs bounded streaming, a language plan, source-specific conditions and version verification.
- [Publica](https://www.data.gouv.fr/reuses/publica) already describes a free French application that explains public-sector offers, including deadlines and competitive-exam access. Its existence weakens any assumption that simple explanations alone differentiate globalGOV in France. We have not independently measured its accuracy, coverage or user outcomes.
- England's [Teaching Vacancies service](https://teaching-vacancies.service.gov.uk/) already provides job search and alerts for a defined education segment. Its [API terms](https://teaching-vacancies.service.gov.uk/pages/terms-and-conditions) permit reuse under the Open Government Licence subject to stated restrictions, including a restriction on charging a fee or commission for contacting, interviewing or hiring a respondent to a reused listing. Technical API access and user advantage still need verification.

These sources do not establish willingness to pay, acquisition costs, comparative conversion, representative user demand, or eligibility accuracy. No numerical market scores are assigned where evidence is missing.

## Decision gates for expansion

1. Run the [NYC pilot](NYC-PILOT.md) with real participants and record both successful and unsuccessful outcomes.
2. Demonstrate reliable freshness and safe recovery for the current source.
3. Compare a candidate market against the official service and at least one meaningful alternative; verify source terms, coverage, language and operational cost.
4. Add the next source only if a specific underserved task and a measurable improvement are supported by evidence. Reconsider the product or target market if the NYC pilot does not support the hypothesis.

# Provenance and Volatility

## Contents
- Snapshot
- Confidence markers
- What decays fastest
- Known gaps at snapshot
- Using this with web access
- Re-verification log — 3 October 2026
- Re-verification log — 22 October 2026
- Re-verification log — 22 November 2026
- Re-verification log — 22 December 2026


## Snapshot

These references were compiled on **11 August 2026** and spot re-verified on **3 October 2026**, **22 October 2026** and **22 November 2026** (see *Re-verification log* below) from primary and first-tier sources: EUR-Lex and the Official Journal, EDPB, national data protection authorities, ICO, Ofcom, the European Commission, the FTC, CPPA, state legislature and AG sites, US federal court opinions, the Copyright Office, NIST, OWASP, PCI SSC, and platform developer documentation.

## Confidence markers

Every substantive claim in these files carries a marker. **Preserve them when you report to the user.**

- **[V] Verified** — checked against a primary or first-tier source at snapshot time. Still subject to change after that date.
- **[S] Snapshot** — accurate at snapshot time but date-, threshold-, or version-sensitive. Re-verify before stating it as current.
- **[U] Uncertain** — contested, in litigation, in legislative flux, or where sources conflicted. Present it to the user as uncertain, with both readings if they matter.

Laundering an `[S]` or `[U]` item into a confident assertion is the most damaging failure mode of this skill. A user who acts on a wrong effective date is worse off than a user who was told to check.

## What decays fastest

Re-verify these before relying on them, in rough order of volatility:

1. **US state AI laws** — effective dates have moved repeatedly, some are enjoined, some were repealed and replaced mid-cycle, and federal preemption efforts are active.
2. **State privacy law scope** — new states take effect on 1 January and 1 July cycles; thresholds and cure periods change.
3. **EU AI Act dates** — amended in July 2026; any guidance written before mid-2026 is unreliable on the high-risk timeline.
4. **EU data/ePrivacy reform** — the data-protection half of the Digital Omnibus is **not law**; Coreper agreed a Council mandate on 21 Oct 2026, but at 22 Nov 2026 Parliament had no position and no trilogue had begun. The EU Digital Fairness Act (11 Nov 2026) is likewise only a proposal. Do not build to proposed cookie or browser-signal provisions.
5. **EU–US transfer framework** — valid at snapshot, with an appeal pending.
6. **Wiretap/pixel litigation** — statutory reform and appellate decisions are actively reshaping which theories survive.
7. **Age-verification and minors' laws** — rapid state adoption plus constitutional litigation.
8. **Platform requirements** — Apple and Google change privacy and account requirements on their own schedule.
9. **Security standards and vendor terms** — OWASP versions, PCI requirements, and LLM vendor retention/training defaults all move.
10. **Penalty amounts** — many are inflation-adjusted annually.

## Known gaps at snapshot

- Jurisdictions outside the EU/UK/US are covered only where they surfaced incidentally (Australia, Canada, Brazil, India). **Do not extrapolate** — if the user targets another market, say the references do not cover it and research it before advising. Moving at 22 Nov 2026 **[S]**: India's DPDP Rules (main obligations 13 May 2027) and Australia's Privacy Act tranche 2 (exposure draft 31 Aug 2026, no start date).
- Sector regimes are covered at gate-detection depth, not implementation depth. The purpose is to recognise the gate and route to counsel, not to compliance-engineer a regulated business.
- Fine tiers, transitional dates, and standard versions were flagged individually where they could not be re-verified.

## Using this with web access

When web access is available, verify in this order before making a claim the user will act on: (1) the effective date, (2) whether the law survived litigation, (3) the threshold and whether the user is over it, (4) the penalty and whether a private right of action exists. Prefer the statute, the regulator's own guidance, or the court's opinion over secondary commentary — law-firm blog posts were a recurring source of the errors corrected during this research, in both directions: this skill itself once dismissed the EU withdrawal function as a myth until the directive was read (see the 22 December 2026 entry).

When web access is unavailable, say so, cite the snapshot date, and mark the affected findings as needing verification.

## Re-verification log — 3 October 2026

**Pass 1** (secondary sources): CA SB 690 signed 30 Sep 2026; Colorado SB 26-189; FCC TCPA revocation order reportedly adopted 30 Sep 2026; FTC negative-option ANPRM March 2026; Data Omnibus first-reading status; AI Omnibus dates; Texas SB 2420.

**Pass 2** (primary sources preferred):

| Item | Result | Source tier | File |
|---|---|---|---|
| UK DUAA commencement | Main provisions 5 Feb 2026 (SI 2026/82); s.164A complaints 19 Jun 2026 | **Primary**: legislation.gov.uk SI 2026/82, SI 2026/31 | `eu-uk.md` |
| CPPA ADMT / risk assessment / audits | Effective 1 Jan 2026; ADMT 1 Jan 2027; RA attestation 1 Apr 2028; audits 2028/29/30 by revenue | **Primary**: cppa.ca.gov rulemaking page + 23 Sep 2025 announcement | `us.md` |
| TAKE IT DOWN §3 | Enforced from 19 May 2026; 48h removal; FTC complaint portal | **Primary**: ftc.gov press releases (May 2026) | `us.md` |
| Colorado SB 26-189 | Repeal-and-reenact confirmed; 1 Jan 2027 date from secondary only → **[U]** | Primary (partial): leg.colorado.gov bill page | `us.md` |
| EU Data Act | Applies 12 Sep 2025; Art 3(1) design duty 12 Sep 2026 (Art 50) | Statute text via secondary mirror + law firms (EUR-Lex not fetched) | `eu-uk.md` |
| EAA transitional | 28 Jun 2030 cap for pre-2025 service contracts (Art 32); "2027 vs 2030" conflict resolved | Statute text quoted in secondary sources | `eu-uk.md` |
| COPPA | Effective 23 Jun 2025; compliance 22 Apr 2026 (90 FR 16918) | Secondary (consistent citations to FR) | `us.md` |
| ADA Title II | DOJ IFR 20 Apr 2026: 26 Apr 2027 / 26 Apr 2028 (FR Doc 2026-07663) | Secondary + SBA Office of Advocacy (federalregister.gov blocked the fetch) | `us.md` |
| ADA Title III trend | 3,117 federal web suits in 2025 (+27%) | Secondary (Seyfarth tracker) → [S] | `us.md`, `lawsuit-vectors.md` |
| GPC states / new laws | 12 GPC states unchanged; IN, KY, RI live 1 Jan 2026 without GPC duty | Secondary → GPC list kept [V] from August, 2027 laws [U] | `us.md` |
| UK OSA | Fines ongoing; categorised register July 2026 | Secondary (Ofcom roadmap page partly) → [S] | `eu-uk.md` |
| PCI DSS 4.0.1 | Future-dated reqs mandatory 31 Mar 2025; v4.0 retired 31 Dec 2024 | Secondary (pcisecuritystandards.org not fetched) → [S] | `security-baseline.md` |
| WA MHMDA + health-data laws | Damages: actual, treble to $25,000 (corrected from "$7,500/violation"); NY HIPA not law | Secondary → [S] | `us.md` |
| BIPA | SB 2979 per-person cap retroactive (7th Cir. *Clay v. Union Pacific*, 1 Apr 2026) | Secondary (multiple firms quoting opinion) | `us.md`, `lawsuit-vectors.md` |
| App-store laws | Utah → 6 May 2027 (HB 498), PRA 31 Dec 2026; Louisiana → 1 Jul 2027 (HB 977); CA AB 1043 1 Jan 2027 | Secondary → [S]; Alabama [U] | `us.md` |
| Reg (EU) 2026/1744 | Pass 3: OJ text opened (eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ:L_202601744): OJ 24.7.2026, in force 3rd day; Art 5(1)(ba)/(bb) + Art 50(2) legacy 2 Dec 2026; Annex III 2 Dec 2027; Annex I 2 Aug 2028 → **[V]**. 2 Feb 2027 watermark date not found → [U] | Primary | `eu-uk.md`, `sector-gates.md` |
| Delete Act / DROP | Pass 3: 1 Aug 2026, 45-day cadence, DROP account duty → **[V]** (cppa.ca.gov/data_brokers/) | Primary | `us.md` |
| Texas TRAIGA HB 149 | Pass 3: signed 22 Jun 2025, effective 1 Jan 2026 → **[V]** (capitol.texas.gov History HB149, 89R) | Primary | `us.md` |
| CA SB 243 reporting | Pass 3: leginfo unreachable; 1 Jul 2027 reporting start from secondary → [S] | — | `us.md` |
| CA SB 690 | leginfo fetch failed → retroactivity detail **[U]** | — | `lawsuit-vectors.md` |
| FCC TCPA order | fcc.gov page not found; stays **[U]** | — | `us.md` |
| Texas SB 2420 | No court order opened → **[U]** | — | `us.md` |

Marker rule applied in pass 2: **[V]** only where a primary source was actually opened (legislation.gov.uk, cppa.ca.gov, ftc.gov, leg.colorado.gov); secondary-only facts are **[S]**; earlier-pass items without primary confirmation are **[U]**. Items whose [V] dates from the 11 Aug snapshot keep it.

**Pass 3 (3 Oct 2026) still unverified:** leginfo (SB 243/942/AB 853/AB 2013) timed out; nysenate.gov and legiscan 403; CRA (Reg 2024/2847) EUR-Lex and digital-strategy pages returned empty; DPF appeal (C-703/25 P) not fetched. Those claims keep their prior markers.

**Still unverified after pass 2:** primary text for Reg 2026/1744, SB 690, the FCC order, Colorado's effective date, the Title II IFR, COPPA FR text, PCI SSC documents, and Ofcom's register. Not re-checked at all: genetic-privacy state list, VPPA, NY SAFE for Kids, Delete Act/DROP, CA SB 942/AB 2013/SB 243, Texas TRAIGA, CRA, DSA, NIS2, DPF appeal, consent-or-pay, adult-content AV state count, everything in `sector-gates.md`, `artifacts.md`, `trigger-map.md`, `exposure-triage.md`.

Pass 1 sources: whitecase.com, acompli.ie, fenwick.com, procopio.com, seyfarth.com, troutmanprivacy.com, burr.com, commlawgroup.com, mslawgroup.com, kelleydrye.com, crowell.com, mofo.com, recordinglaw.com. Pass 2 adds: legislation.gov.uk/uksi/2026/82, cppa.ca.gov/regulations/ccpa_updates.html, cppa.ca.gov/announcements/2025/20250923.html, ftc.gov/news-events/news/press-releases/2026/05/ftc-begins-enforcing-take-it-down-act, leg.colorado.gov/bills/sb26-189, reedsmith.com (Title II IFR), advocacy.sba.gov, adatitleiii.com, wsgr.com (Data Act), lw.com and davispolk.com (COPPA), insideprivacy.com (BIPA), loeb.com and recordinglaw.com (Utah/Louisiana), enzuzo.com (MHMDA), 360advanced.com (PCI), reedsmith.com (OSA).

## Re-verification log — 22 October 2026

Web search plus the primary pages named below. **[V]** only where a primary source (regulator, official journal, court, government site, or the instrument itself) was read; otherwise **[S]**; conflicting sources **[U]**.

| Item | Result | Marker | Source | File |
|---|---|---|---|---|
| Digital Omnibus (data) | Not law; Coreper votes 7 and 11 Oct failed; Presidency text of 2 Oct keeps cookies in ePrivacy 5(3), deletes 88a/88b incl. browser signal, 4-month re-ask; post-12 Oct mandate status unclear | [S] / [U] | agenceurope.eu, research.eutechreg.com, ppc.land | `eu-uk.md` |
| DPF appeal C-703/25 P | Pending; Microsoft admitted as intervener 4 Jun 2026 | [S] | dataguidance.com, haerting.ch | `eu-uk.md` |
| CRA reporting | Applies since 11 Sep 2026 via ENISA SRP; legacy products covered | [V] date/SRP, [S] clocks/legacy | digital-strategy.ec.europa.eu/en/policies/cra-reporting, enisa.europa.eu SRP press release, hlc.com | `eu-uk.md` |
| UK OSA | Register published 10 Jul 2026; age-assurance fines (Feb, Sep 2026) | [V] | ofcom.org.uk bulletin Oct 2026 and fine notices | `eu-uk.md` |
| EU AI Act 2 Dec 2026 dates | Unchanged from 3 Oct OJ check; now ~6 weeks out | [V] (3 Oct) | OJ L 2026/1744 | `eu-uk.md` |
| CA SB 690 | Operative 1 Jan 2027; retroactive to pending claims in actions filed on/after 1 Jan 2025; not demand letters | [U]→[S] | ketch.com, glaserweil.com, bakerdonelson.com, calawyers.org | `lawsuit-vectors.md` |
| FCC 26-67 | Adopted 30 Sep, released 1 Oct 2026; effective 30 days after FR publication; replaces 31 Jan 2027 date; FR publication not found | [V] / effective date [U] | docs.fcc.gov/public/attachments/FCC-26-67A1.pdf | `us.md` |
| Colorado SB 26-189 | Effective 1 Jan 2027; AG rules comment close and hearing 26 Oct 2026 | [S] date, [V] comments | coag.gov/ai, secureprivacy.ai | `us.md` |
| Texas SB 2420 | Stay in force; SCOTUS denied vacatur 6 Jul; argued 4 Aug; no opinion | [S] | texasdatalaw.com, recordinglaw.com | `us.md` |
| 2027 state privacy laws | OK, LA 1 Jan 2027; AL 1 May 2027; VT conflicting (2027 vs 2028); DE threshold 10,000 from 2027; GPC 2027 list conflicting | [S] / [U] | regwatch.io, privacyworld.blog, complyjet.com, risingline.com | `us.md` |
| CA 2026 bills | SB 1119, SB 867, AB 1709, AB 2246, AB 1856 signed 10 Sep ([V] gov.ca.gov); AB 2713, AB 1979, AB 1609, AB 883, AB 2561 signed ([S]); AB 1609 $500M threshold and AB 883 30-day scope [U] | mixed | gov.ca.gov, calawyers.org, wsgr.com, kelleydrye.com, govbuddy.com | `us.md` |
| ADA Title II | Dates unchanged (26 Apr 2027 / 26 Apr 2028); NFB challenge reported, no ruling | [S] (ada.gov not opened) | titleii.org, consumerfinancialserviceslawmonitor.com | `us.md` |

**Not re-checked on 22 Oct 2026:** everything in `sector-gates.md`, `artifacts.md`, `trigger-map.md`, `exposure-triage.md`; PCI DSS; COPPA; BIPA; MHMDA; Utah, Louisiana and Alabama app-store laws; CA SB 243 / SB 942 / AB 2013; Delete Act cadence beyond AB 883; DSA; NIS2; EAA; UK DUAA; consent-or-pay.

## Re-verification log — 22 November 2026

Web search plus primary pages where they loaded; same marker rule as above. Several primary pages blocked fetching this pass (consilium.europa.eu, federalregister.gov, ofcom.org.uk, legislature.vermont.gov), so their rows are **[S]**.

| Item | Result | Marker | Source | File |
|---|---|---|---|---|
| Digital Omnibus (data) | Council mandate agreed by Coreper 21 Oct 2026 (doc 14756/26): cookies stay in ePrivacy 5(3), wider consent exemptions for audience and contextual-ad measurement, 4-month re-ask; no Parliament position, no trilogue; not law | [S] | consilium.europa.eu press release (title only), iapp.org, cuatrecasas.com | `eu-uk.md` |
| Digital Fairness Act | Commission proposal 11 Nov 2026 (dark patterns, addictive design, trials into subscriptions, auto-renewal, cancellation, human contact); not law | [V] | commission.europa.eu "Review of EU consumer law" page | `eu-uk.md` |
| AI Act Art 50 guidance | Final transparency Code of Practice 10 Jun 2026; Commission guidelines C(2026) 5054 adopted 20 Jul 2026; content not reviewed | [V] existence | digital-strategy.ec.europa.eu | `eu-uk.md` |
| AI Act 2 Dec 2026 dates | No further amendment found | [V] (3 Oct OJ check) | — | `eu-uk.md` |
| UK Information Commission | ICO functions passed to the Information Commission 30 Sep 2026 (Commencement No. 9) | [V] | gov.uk DUAA commencement plans (updated 12 Oct 2026) | `eu-uk.md` |
| Ofcom Additional Safety Measures | Statement reported mid-Nov 2026; in-force date of the amended codes conflicting | [S] / [U] | ofcom.org.uk (snippets only) | `eu-uk.md` |
| FCC 26-67 | Published 26 Oct 2026 (FR Doc 2026-21821), effective 25 Nov 2026; companion proposal 2026-21820 | [S] | federalregister.gov (search hit), womblebonddickinson.com | `us.md` |
| Vermont privacy (Act 145) | Effective 1 Jan 2028 per statute page tags and most trackers | [S] | legislature.vermont.gov (snippet), venable.com, benesch.com | `us.md` |
| Colorado HB 26-1263 | Chatbot-operator duties incl. age estimation and minor protections from 1 Jan 2027 | [V] | leg.colorado.gov/bills/hb26-1263 | `us.md` |
| Texas SB 2420; Utah, Louisiana, CA AB 1043; Colorado SB 26-189 rules; CPPA ADMT; FTC negative option; ADA Title II; federal AI preemption; DPF appeal | No change found in the window | prior markers kept | — | `us.md`, `eu-uk.md` |
| Outside scope | India DPDP main obligations 13 May 2027; Australia Privacy Act tranche 2 exposure draft 31 Aug 2026, no start date | [S] | tribuneindia.com, hsfkramer.com | provenance |

Passed since: 25 Nov 2026 (TCPA, confirmed 22 Dec), 2 Dec 2026 (AI Act, not re-checked). Upcoming dates to re-check: 1 Jan 2027 (Colorado, California, Oklahoma, Louisiana, Alabama app-store law, CPPA ADMT). The 31 Dec 2026 Utah date once listed here was wrong; see the 22 Dec log.

**Not re-checked on 22 Nov 2026:** CRA guidance after 11 Sep; COPPA; CA SB 243, SB 690 and AB 1043 text; BIPA; NY laws; everything in `sector-gates.md`, `lawsuit-vectors.md`, `artifacts.md`, `trigger-map.md`, `exposure-triage.md`.

## Re-verification log — 22 December 2026

Two corrections, three US dates confirmed from primary text, and wording for dates that have passed. No full pass.

| Item | Result | Marker | Source | File |
|---|---|---|---|---|
| EU withdrawal function | Earlier entry was wrong. Art 1 of Directive (EU) 2023/2673 inserts Art 11a into Directive 2011/83/EU for all distance contracts concluded through an online interface; Member States apply it from 19 June 2026 | [V] | eur-lex.europa.eu (directive text) | `eu-uk.md` |
| AI Act Art 5(1)(g) | Gender is not on the list of inferred traits | [V] | Reg (EU) 2024/1689 text | `eu-uk.md` |
| CA SB 690 | Chaptered text read (Ch. 976, Stats. 2026): §637.2(d), Attorney General only for website and app §638.51 claims; retroactive to actions commenced within two years before the operative date. leginfo still blocks fetching, so the text came from a mirror of the official record; 1 Jan 2027 is the default date for a bill with no urgency clause | [S]→[V] | govbuddy.com (chaptered text), morganlewis.com, apcp.assembly.ca.gov (committee analysis) | `lawsuit-vectors.md` |
| FCC 26-67 | Final rule, 91 FR 67214, effective 25 Nov 2026 | [S]→[V] | federalregister.gov (document text) | `us.md` |
| Colorado SB 26-189 | Duties start 1 Jan 2027; no new private right of action; 60-day cure until 1 Jan 2030; rules due by 1 Jan 2027, no adoption notice found | [S]→[V] | leg.colorado.gov (summary as enacted) | `us.md` |
| Utah HB 498 | Earlier entry was wrong. The bill strikes "Effective 12/31/26" from §13-76-401 and allows civil actions "beginning May 6, 2027". Read in the 2nd substitute (26 Feb 2026), not the enrolled bill, because le.utah.gov timed out; a search extract of the current code section gives the same date | [S] | docs.i360.santaclarautah.gov (bill text), wiley.law, loeb.com | `us.md` |
| Alabama HB 161 | Effective 1 Jan 2027; CCIA suit reported 28 Oct 2026, no ruling found | [U]→[S] | loeb.com, mlex.com | `us.md` |
| Texas SB 2420 | 4 June 2026 stay order read; no merits opinion found | [S]→[V] (stay only) | ca5.uscourts.gov | `us.md` |

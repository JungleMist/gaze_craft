# Presentation

The editable source is `main.tex`, using the course's ChPresentation Beamer theme.
`main.pdf` combines the revised opening with the exact latest teammate pages.
Build it with Tectonic and PyMuPDF:

```powershell
python docs/presentation/build.py
```

The helper compiles only the revised opening, repairs a missing first-page opacity resource
that can occur with the XeTeX PDF driver, and combines the first six rendered
pages with the nine unmodified teammate pages stored in
`assets/teammate-pages-569c44a.pdf`. This preserves their original PDF rendering
even when local fonts differ. The source from the methods slide onward is also
unchanged from upstream commit `569c44a`. To revise the teammate pages in a
future update, refresh that snapshot from their approved PDF. Direct compilation
of `main.tex` instead rebuilds all pages and can reflow text in a different TeX
environment. No study sessions or model downloads are needed.
The motivation slide uses editable conceptual layout illustrations. The
calibration images illustrate nine-point calibration and five-point validation. They
are interface demonstrations, not recordings of participant gaze.

## Slide order and speaking time

The deck has 15 PDF pages. The cover and added related-work page are unnumbered,
so the original body footer remains 13/13. References are for consultation rather
than a spoken section.

| Presenter | PDF pages | Content | Suggested budget |
| --- | --- | --- | --- |
| Yuxuan Ouyang | 1-6 | Cover, agenda, motivation, related work, workflow, capture | 2:55 |
| Junhang Su | 7-10 | Method, heatmaps, exhibition A/B/C, pickup | 3:15 |
| Chenhui Liu | 11-14 | Interpretation, limitations, conclusion, thanks | 1:35 |
| All | 15 | References during Q&A | No prepared speech |

The teammates' original speaking budgets remain unchanged. These are rehearsal
targets, not measured recording durations. The speaking target remains 7:45,
leaving 15 seconds before the eight-minute limit. At 120
words/minute, an 850-900-word script takes approximately 7:05-7:30 without pauses.
Present the main findings rather than reading every number or implementation
detail. The extra related-work page changes the old script's page references:
old pages 4-14 are now pages 5-15.

## Opening script

The current [six-page English opening script](opening-script-en.md) contains
331 spoken words, including the full project title. Pure reading time is about
2:46 at 120 words/minute, 2:33 at 130, or 2:22 at 140. The existing 2:55 speaking
budget remains unchanged. These estimates exclude pauses and slide changes.
The motivation introduces layout guidance and search difficulty; it no longer
uses the earlier exhibition lookup example. The related-work slide leaves the
full system process to the workflow slide.

Sources: [GRIDS project](https://userinterfaces.aalto.fi/grids/) and
[EyeFormer paper](https://arxiv.org/abs/2404.10163). The related-work slide gives
its own author/year references and source links so the teammates' original
references page can remain unchanged.

## Integration scope

This version starts from upstream commit `569c44a` (December 1, 2026), retaining
the new exhibition C0 outcomes. It integrates the revised opening and adds the
related-work page. The December 2 revision aligns the opening with the approved
331-word speaking script and includes that script in the repository. It does not change the teammates' text, figures, timings or
page layouts, the experiment implementation, participant data, or report.

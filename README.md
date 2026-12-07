# GazeCraft

GazeCraft is a browser-based research prototype for improving how people find information on multi-page websites. It combines webcam eye tracking, navigation logs, and task responses to identify problems and propose layout changes for human review. The study scenarios cover exhibition ticketing, clinic navigation, and parcel pickup. Gaze capture runs locally in the browser with participant consent.

## Getting started

Use Node.js 22.12 or later and npm. Node.js 24 LTS is recommended. First-time setup requires internet access to install dependencies and download the default eye-tracking assets.

```sh
git clone https://github.com/JungleMist/gaze_craft.git
cd gaze_craft
npm ci
npm run dev
```

Open the [app](http://localhost:5173/) or the [experiment console](http://localhost:5173/experiment). Camera access requires localhost or HTTPS.

The offline layout optimizer requires Google Chrome. To download its default model, run `npm run model:setup` from the repository root.

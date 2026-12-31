# Experts Debate: the web app

The Next.js interface: the 3D war room, the briefing and the case file. It needs the moderator API, so start the whole project first: see the [main README](../README.md#quick-start).

```bash
npm ci
npm run dev        # the app, against the API on port 8100
npm test           # unit tests
npm run e2e        # browser tests with a mocked API
```

- `app/`: pages
- `components/stage/`: the 3D room (three.js and GSAP)
- `lib/`: API calls, live progress and types
- `public/cast/`: the characters, with [their licenses](public/cast/LICENSES.md)

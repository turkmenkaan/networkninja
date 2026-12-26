The page the agent serves is built into `ui/` here, from `web/`:

```sh
cd web && npm ci && npm run build:console
```

`ui/` is not committed. The Dockerfile builds it.

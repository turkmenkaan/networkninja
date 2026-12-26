# Builds the page and the agent from source. Run it from the repository root:
#   docker build -f lab-agent/Dockerfile -t networkninja/lab-agent:phase3 .
# A small VM may not have the memory for it: then build on the host instead and
# use Dockerfile.prebuilt (see README).
FROM node:24-alpine3.24 AS ui
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY web ./
COPY lab-agent/protocol/protocol.ts ../lab-agent/protocol/
RUN npm run build:console

FROM golang:1.26.12-alpine3.24 AS build
WORKDIR /src
COPY lab-agent/go.mod lab-agent/go.sum ./
RUN go mod download
COPY lab-agent/*.go ./
COPY lab-agent/static ./static
COPY --from=ui /src/lab-agent/static/ui ./static/ui
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /lab-agent .

# containerlab's own image: the program and the tools it calls.
FROM ghcr.io/srl-labs/clab:0.83.0
COPY --from=build /lab-agent /usr/local/bin/lab-agent
ENTRYPOINT ["lab-agent"]

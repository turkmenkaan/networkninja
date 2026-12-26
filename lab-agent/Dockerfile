# Builds from source. The compiler needs roughly 300 MB of free memory; on a
# small VM cross-compile instead and use Dockerfile.prebuilt (see README).
FROM golang:1.26.12-alpine3.24 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
COPY static ./static
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /lab-agent .

FROM scratch
COPY --from=build /lab-agent /lab-agent
ENTRYPOINT ["/lab-agent"]

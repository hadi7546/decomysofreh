FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /decomysofreh-backend ./cmd/server

FROM alpine:3.21
ARG COMMIT_SHA=
ENV COMMIT_SHA=$COMMIT_SHA
RUN apk add --no-cache ca-certificates tzdata
COPY --from=build /decomysofreh-backend /decomysofreh-backend
EXPOSE 3748
ENTRYPOINT ["/decomysofreh-backend"]

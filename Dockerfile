FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.4.5-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3000 DATA_DIR=/data CONNECTION_IDLE_TIMEOUT=90
RUN mkdir -p /data && chown bun:bun /data
COPY --from=build /app/build ./build
COPY --from=build /app/package.json ./
USER bun
EXPOSE 3000
CMD ["bun", "./build"]

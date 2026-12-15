FROM node:24-slim
WORKDIR /app
RUN npm init -y >/dev/null && npm pkg set type=module && npm install --no-audit --no-fund fake-indexeddb@6 linkedom@0.18 && npm cache clean --force
COPY run.mjs build.mjs ./
COPY scripts/ ./scripts/
USER node
ENV NODE_OPTIONS=--disable-warning=ExperimentalWarning
CMD ["node", "run.mjs"]

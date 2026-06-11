# Warden — dev commands.
# Everything through Docker, no local toolchains. Secret operations are OFFLINE
# (`--network none`) so key material cannot leak over the network during generation.

COMPOSE    := docker compose
SIGNER_DIR := services/signer
TEST_IMG   := warden-signer-test
NODE_IMG   := node:20-alpine

# One-off node container with NO network: the repo is mounted at /repo.
NODE_OFFLINE := docker run --rm --network none -u $$(id -u):$$(id -g) -v "$(CURDIR)":/repo -w /repo $(NODE_IMG)

.DEFAULT_GOAL := help
.PHONY: help start stop restart ps logs build tests lint gen rotate-hmac seed seed-db migrate isolation security clean \
        vault-init vault-reload tenant-add tenant-list tenant-export apikey-create apikey-revoke master-key-rotate

CLI_RUN := $(COMPOSE) run --rm -T cli node src/vault.js

help: ## show the list of commands
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | sort \
	  | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

start: ## bring up the stack (api+signer+mysql), rebuilding images
	$(COMPOSE) up -d --build

stop: ## stop the stack (the mysql volume is kept)
	$(COMPOSE) down

restart: ## restart the containers
	$(COMPOSE) restart

ps: ## container status
	$(COMPOSE) ps

logs: ## logs of all services (follow)
	$(COMPOSE) logs -f

build: ## build images without starting
	$(COMPOSE) build

tests: ## run signer unit/e2e tests in a container with NO network
	docker build --target test -t $(TEST_IMG) $(SIGNER_DIR)
	docker run --rm --network none $(TEST_IMG)

lint: ## eslint (no-outbound rule) in a container with NO network
	docker build --target test -t $(TEST_IMG) $(SIGNER_DIR)
	docker run --rm --network none $(TEST_IMG) npm run lint

gen: ## generate MISSING secrets (offline, idempotent)
	@$(NODE_OFFLINE) node scripts/gen-secrets.mjs

rotate-hmac: ## rotate the api<->signer HMAC + restart signer/api (offline generation)
	@$(NODE_OFFLINE) node scripts/gen-secrets.mjs --force api_signer_hmac
	$(COMPOSE) restart signer api

migrate: ## apply DB migrations (mini migrator in the api image)
	$(COMPOSE) up -d --wait mysql
	$(COMPOSE) run --rm --no-deps api node src/migrate.js

seed: ## (dev) seed the vault with test tenants (offline)
	@$(NODE_OFFLINE) node scripts/seed-test-vault.mjs

seed-db: ## (dev) create test tenants + api keys in the DB
	$(COMPOSE) up -d --wait mysql
	$(COMPOSE) run --rm --no-deps api node src/seed-test-db.js

isolation: ## check that the signer is isolated from the internet
	./scripts/check-isolation.sh

security: ## combined security gate (static + live, if the stack is up)
	./scripts/security-check.sh

# --- Admin CLI (vault & tenants) — run in a controlled environment, not in prod ---

vault-init: ## (admin) initialize the vault + master key
	$(CLI_RUN) init

vault-reload: ## reload the vault in the signer (SIGHUP)
	$(COMPOSE) kill --signal SIGHUP signer

tenant-add: ## (admin) create a tenant: make tenant-add NAME="Acme" [IMPORT=1]
	$(COMPOSE) up -d --wait mysql
	$(CLI_RUN) tenant:add --name "$(NAME)" $(if $(IMPORT),--import-mnemonic,)
	$(MAKE) vault-reload

tenant-list: ## (admin) list tenants
	$(COMPOSE) up -d --wait mysql
	$(CLI_RUN) tenant:list

tenant-export: ## (admin) export a mnemonic: make tenant-export TENANT=tnt_xxx
	$(CLI_RUN) tenant:export --tenant "$(TENANT)" --confirm

apikey-create: ## (admin) issue an API key: make apikey-create TENANT=tnt_xxx LABEL=prod
	$(COMPOSE) up -d --wait mysql
	$(CLI_RUN) apikey:create --tenant "$(TENANT)" $(if $(LABEL),--label "$(LABEL)",)

apikey-revoke: ## (admin) revoke a key: make apikey-revoke KEY_ID=42
	$(COMPOSE) up -d --wait mysql
	$(CLI_RUN) apikey:revoke --key-id "$(KEY_ID)"

master-key-rotate: ## (admin, OFFLINE) rotate the vault master key (then make restart)
	$(CLI_RUN) master-key:rotate --confirm
	@echo ">>> now run: make restart  (the signer reloads with the new key)"

clean: ## DANGER: down + remove the mysql volume (DB data is lost)
	$(COMPOSE) down -v

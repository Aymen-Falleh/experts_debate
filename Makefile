.PHONY: up down test lint fmt
up:
	docker compose up --build
down:
	docker compose down
test:
	@echo "no tests yet"
lint:
	uvx ruff check . && uvx ruff format --check .
fmt:
	uvx ruff check --fix . && uvx ruff format .

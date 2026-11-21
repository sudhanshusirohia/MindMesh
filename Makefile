.PHONY: backend frontend wrapper start restart restart-backend restart-frontend restart-wrapper stop help

VENV = .venv/bin
UVICORN = $(VENV)/uvicorn
WRAPPER_UVICORN = ../LLMWrapperService/.venv/bin/uvicorn
NPM = npm

help:
	@echo "MindMesh service commands:"
	@echo "  make start              Start all services (wrapper + backend + frontend)"
	@echo "  make backend            Start backend only"
	@echo "  make frontend           Start frontend only"
	@echo "  make wrapper            Start LLMWrapperService only"
	@echo "  make restart            Restart all services"
	@echo "  make restart-backend    Restart backend only"
	@echo "  make restart-frontend   Restart frontend only"
	@echo "  make restart-wrapper    Restart LLMWrapperService only"
	@echo "  make stop               Stop all services"

wrapper:
	cd ../LLMWrapperService && $(WRAPPER_UVICORN) main:app --host 127.0.0.1 --port 9000 --reload

backend:
	$(UVICORN) backend.main:app --reload --host 0.0.0.0 --port 8000

frontend:
	cd frontend && $(NPM) run dev

start:
	@echo "Starting LLMWrapperService..."
	@cd ../LLMWrapperService && $(WRAPPER_UVICORN) main:app --host 127.0.0.1 --port 9000 --reload & echo $$! > /tmp/llmwrapper.pid
	@echo "Starting backend..."
	@$(UVICORN) backend.main:app --reload --host 0.0.0.0 --port 8000 & echo $$! > .backend.pid
	@echo "Starting frontend..."
	@cd frontend && $(NPM) run dev

stop:
	@if [ -f /tmp/llmwrapper.pid ]; then \
		kill $$(cat /tmp/llmwrapper.pid) 2>/dev/null && echo "LLMWrapperService stopped" || echo "LLMWrapperService was not running"; \
		rm -f /tmp/llmwrapper.pid; \
	fi
	@pkill -f "uvicorn main:app" 2>/dev/null || true
	@if [ -f .backend.pid ]; then \
		kill $$(cat .backend.pid) 2>/dev/null && echo "Backend stopped" || echo "Backend was not running"; \
		rm -f .backend.pid; \
	fi
	@pkill -f "uvicorn backend.main" 2>/dev/null && echo "Backend stopped" || true
	@pkill -f "vite" 2>/dev/null && echo "Frontend stopped" || echo "Frontend was not running"

restart-wrapper:
	@pkill -f "uvicorn main:app" 2>/dev/null || true
	@echo "Restarting LLMWrapperService..."
	cd ../LLMWrapperService && $(WRAPPER_UVICORN) main:app --host 127.0.0.1 --port 9000 --reload

restart-backend:
	@pkill -f "uvicorn backend.main" 2>/dev/null || true
	@echo "Restarting backend..."
	$(UVICORN) backend.main:app --reload --host 0.0.0.0 --port 8000

restart-frontend:
	@pkill -f "vite" 2>/dev/null || true
	@echo "Restarting frontend..."
	cd frontend && $(NPM) run dev

restart: stop start

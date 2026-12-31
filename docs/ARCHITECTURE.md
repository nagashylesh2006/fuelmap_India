# FUELMAP INDIA — System Architecture & Technical Specification

## 1. Architectural Overview

FUELMAP INDIA is a modular, multi-portal mobility and fuel intelligence ecosystem built around a single REST + WebSocket-ready backend, a centralized RBAC authentication layer, a relational/geospatial database, and a tool-calling AI intelligence service.

```text
+-------------------------------------------------------------------------+
|                   React + TypeScript + Tailwind SPA                     |
|  [User Portal]  [Fleet Portal]  [Operator Portal]  [CRM]  [Company Admin] |
|  Leaflet India Map | Route Planner | Voice & Text AI Drawer | i18n (8)  |
+------------------------------------+------------------------------------+
                                     | HTTPS / REST (JWT + HTTP-only option)
+------------------------------------v------------------------------------+
|                  Node.js + Express + TypeScript API                     |
|  Auth & RBAC | Vehicles & Telemetry | Stations & Geo | Reachability     |
|  Data Reliability Engine | AI Agent (Tools + RAG) | Emergency | Reports |
|  Fleet Isolation | Operator Portal | CRM & Tickets | Admin & Audit      |
+-------------------+---------------------------+-------------------------+
                    |                           |
      +-------------v-------------+   +---------v-----------------+
      | Database Layer            |   | External Provider Adapters |
      | - Dev/Local: node:sqlite  |   | - OSRM Road Routing API    |
      |   (31+ relational tables) |   | - OpenAI / Gemini LLM API  |
      | - Prod: PostgreSQL/PostGIS|   | - Web Speech STT / TTS     |
      |   + Redis cache adapter   |   | - Email / Push / SMS hooks |
      +---------------------------+   +----------------------------+
```

### Runtime Database Strategy (Honest Transparency)
- **Production Target**: PostgreSQL 16 + PostGIS 3.4 (`database/postgres/001_schema.sql`, `docker-compose.yml`), Redis for caching/rate-limits/queues.
- **Local Executable Runtime**: Because PostgreSQL and Docker are not installed in this Windows environment, the live server persists all data in a local SQLite database using Node.js 26's built-in `node:sqlite` (`server/data/fuelmap.sqlite`) with foreign keys enabled, WAL mode, full normalized relational schema across all 31+ tables, and bounding-box + Haversine geospatial queries paired with OSRM road routing.

## 2. Folder Structure

```text
e:\FUEL WEB
├── docs/
│   ├── ARCHITECTURE.md
│   └── API_DOCS.md
├── database/
│   └── postgres/
│       └── 001_schema.sql          # Full PostgreSQL + PostGIS DDL (31+ tables)
├── server/
│   ├── src/
│   │   ├── config/env.ts           # Validated environment config
│   │   ├── db/
│   │   │   ├── connection.ts       # node:sqlite singleton + WAL + FK
│   │   │   ├── migrate.ts          # Relational schema migration
│   │   │   └── seed.ts             # India-wide demo dataset (clearly labelled)
│   │   ├── middleware/
│   │   │   ├── auth.ts             # JWT verification, RBAC, org isolation
│   │   │   ├── rateLimit.ts        # In-memory sliding window limiter
│   │   │   └── errorHandler.ts     # Structured error responses
│   │   ├── services/
│   │   │   ├── geoService.ts       # Haversine, OSRM road routing + fallback
│   │   │   ├── reachabilityService.ts # Fuel/EV range & route stop planner
│   │   │   ├── dataQualityService.ts  # Duplicates, outliers, freshness scoring
│   │   │   ├── aiService.ts        # LLM adapter + secure tool calling + RAG
│   │   │   ├── notificationService.ts # In-app notifications & preferences
│   │   │   └── auditService.ts     # Sensitive action audit trail
│   │   ├── routes/                 # Modular REST routers
│   │   ├── utils/                  # Password scrypt hashing, JWT, validators
│   │   ├── app.ts                  # Express app composition
│   │   └── server.ts               # HTTP entrypoint
│   └── test/                       # Node test runner integration & unit tests
├── client/
│   ├── public/                     # PWA manifest, service worker, icons
│   ├── src/
│   │   ├── api/                    # Typed API client + TanStack Query hooks
│   │   ├── components/             # Handcrafted UI primitives, gauges, map, AI drawer
│   │   ├── context/                # Auth, Theme, Language, Toast/Alerts
│   │   ├── i18n/                   # 8 Indian languages (en, ta, hi, te, kn, ml, bn, mr)
│   │   ├── layouts/                # User shell, Enterprise collapsible sidebar shell
│   │   ├── pages/
│   │   │   ├── auth/               # Login, Register, Password Recovery
│   │   │   ├── user/               # Dashboard, Vehicles, Map, Routes, Expenses, Emergency
│   │   │   ├── fleet/              # Fleet Dashboard, Vehicles/Drivers, Expenses, AI Insights
│   │   │   ├── operator/           # Station Management, Availability/Prices, Analytics
│   │   │   ├── crm/                # Customers, Tickets, AI Reply Copilot, Analytics
│   │   │   └── admin/              # Overview, Users/RBAC, Verification Queue, AI Admin, Audit
│   │   └── main.tsx
├── docker-compose.yml
├── .env.example
└── README.md
```

## 3. Roles & Permissions (RBAC Matrix)

| Role | Portal Access | Data Scope |
|---|---|---|
| `vehicle_owner` | User Portal | Own vehicles, readings, expenses, saved routes, favourites, emergency requests, own tickets |
| `fleet_admin` | Fleet Portal (+ User basics) | Isolated strictly to own `fleet_org_id` vehicles, drivers, fuel budgets, reports |
| `station_operator` | Operator Portal | Isolated strictly to stations owned by own `operator_id` |
| `crm_agent` | CRM Portal | Customers, support tickets, feedback, AI drafting assistant (human review required before send) |
| `company_admin` | Admin Portal + CRM + Verification | Platform overview, station verification workflow, users, operators, fleets, reports, audit logs |
| `super_admin` | All Portals | Full RBAC, AI provider configuration, system settings, audit logs |

## 4. Core Domain Guarantees

1. **No Fabricated Live Data**: Every station record stores `data_source_id`, `verification_status` (`verified_live`, `recently_confirmed`, `operator_reported`, `user_reported`, `stale`, `unverified`), `availability_status` (`available`, `limited`, `unavailable`, `unknown`), `last_verified_at`, and `is_demo`.
2. **Distinguish Telemetry vs Manual vs Estimated**: Fuel/battery readings explicitly record `reading_source` (`manual`, `estimated`, `telemetry`, `obd2`, `manufacturer_api`).
3. **Road-Distance Reachability**: Reachability calls OSRM (`router.project-osrm.org`) when enabled and reachable, with a transparent road-winding factor fallback (`straight_line * 1.28`) labelled clearly as `estimated_road` when offline or rate-limited.
4. **Secure AI Tool Calling**: AI assistant never invents prices, station stock, or distances. It invokes audited backend tools scoped strictly to the authenticated user's ID, role, and org ID. Mutating actions (e.g., creating a support ticket or emergency request) require explicit user confirmation in the UI before execution.
5. **Multilingual & Voice**: 8 Indian languages (`en`, `ta`, `hi`, `te`, `kn`, `ml`, `bn`, `mr`) with Indian numbering (`en-IN`), INR (`₹`), Unicode Noto Sans fonts, and browser Web Speech STT/TTS with graceful text fallback.

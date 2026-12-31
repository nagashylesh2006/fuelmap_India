# FUELMAP INDIA — REST API Reference

Base URL: `http://localhost:4000/api`  
Auth: `Authorization: Bearer <jwt>`

## Health
- `GET /health` — Server status, active DB engine, routing & AI provider flags.

## Authentication & Profile
- `GET /auth/languages` — Enabled Indian languages (8).
- `POST /auth/register` — Register (`vehicle_owner`, `fleet_admin`, `station_operator`).
- `POST /auth/login` — Sign in, returns JWT + user profile.
- `POST /auth/forgot-password` — Simulated password reset hook (SMTP-ready).
- `GET /auth/me` — Authenticated user profile & preferences.
- `PATCH /auth/profile` — Update language, theme, alert thresholds, location consent.
- `GET /auth/export-my-data` — Download personal account data JSON.

## Vehicles & Monitoring
- `GET /vehicles` — List authenticated user's vehicles with calculated range & level status.
- `POST /vehicles` — Register vehicle (Petrol/Diesel/EV/CNG/Hydrogen).
- `PATCH /vehicles/:id` — Update vehicle attributes & alert thresholds.
- `DELETE /vehicles/:id` — Delete vehicle.
- `POST /vehicles/:id/readings` — Log reading (`manual`, `estimated`, `telemetry`, `obd2`, `manufacturer_api`) and evaluate low/critical alerts.
- `GET /vehicles/:id/readings` — Historical readings.

## Stations, Geospatial & Reachability
- `GET /stations` — Query params: `q`, `categories`, `availability`, `brand`, `state`, `open24x7`, `minRating`, `connectorType`, `minPowerKw`, `lat`, `lng`, `radiusKm`.
- `GET /stations/cities` — Supported India city coordinates reference.
- `GET /stations/reachability` — Params: `vehicleId`, `lat`, `lng`, `levelPct`. Returns `recommended`, `reachable`, `unreachable` based on road distance + 15% safety reserve.
- `POST /stations/plan-route` — Origin, destination, vehicleId, levelPct, saveRoute. Returns OSRM/fallback polyline, corridor stations, suggested stops, EV charge times & INR cost estimate.
- `GET /stations/saved-routes/list` — User's saved routes.
- `GET /stations/favorites/list` — Favourite stations.
- `GET /stations/:id` — Full station details + reviews.
- `POST /stations/:id/favorite` — Toggle favourite.
- `POST /stations/:id/reviews` — Add rating/review.
- `POST /stations/:id/report-status` — Submit user availability report into verification queue.

## Fuel History & Expenses
- `GET /expenses` — Transactions, monthly chart series, vehicle-wise comparison.
- `POST /expenses` — Record refueling/charging transaction.
- `GET /expenses/export.csv` — Download CSV report.

## AI Intelligence
- `POST /ai/chat` — Context-aware multilingual assistant with secure tool calling & action confirmation proposals.
- `GET /ai/conversations` — Conversation history.
- `GET /ai/conversations/:id/messages` — Conversation messages.
- `DELETE /ai/conversations/:id` — Delete conversation.
- `GET /ai/insights` — Personalized consumption/spend insights.

## Emergency Assistance
- `GET /emergency/status` — Safety triggers, reachable compatible stations, official helplines (`112`, `1033`), request history.
- `POST /emergency/requests` — Log assistance request (explicit non-auto-dispatch notice).

## Fleet Portal (`fleet_admin`, `super_admin`) — Org-Isolated
- `GET /fleet/overview` — Vehicles, drivers, expenses, monthly spend, budget utilization, AI fleet insights.
- `POST /fleet/drivers` — Add driver.
- `POST /fleet/vehicles` — Add fleet vehicle.
- `GET /fleet/export.csv` — Download fleet CSV report.

## Station Operator Portal (`station_operator`, `super_admin`) — Owner-Isolated
- `GET /operator/stations` — Operator's stations, ratings, feedback, demo view estimates.
- `POST /operator/stations` — Register new station (enters verification queue).
- `PATCH /operator/stations/:id` — Update availability, hours, fuel prices, EV connector ports.

## CRM Portal (`crm_agent`, `company_admin`, `super_admin`)
- `POST /crm/tickets/submit` — Any authenticated user can submit a ticket.
- `GET /crm/overview` — Customers, tickets, analytics.
- `PATCH /crm/tickets/:id` — Update status, priority, notes, assignment.
- `GET /crm/tickets/:id/replies` — Reply thread.
- `POST /crm/tickets/:id/replies` — Add reply/internal note.
- `POST /crm/tickets/:id/ai-draft` — Generate human-reviewable AI draft reply.

## Admin & Data Reliability (`company_admin`, `super_admin`)
- `GET /admin/notifications/mine` — Shared authenticated user notifications.
- `POST /admin/notifications/:id/read` — Mark read.
- `GET /admin/overview` — Platform metrics, fuel & verification distribution, AI usage, quality summary.
- `GET /admin/users` — Users & roles.
- `PATCH /admin/users/:id/role` — (`super_admin`) Change user role/status.
- `GET /admin/data-quality` — Automated checks + data sources + verification queue.
- `POST /admin/verifications/:id/decision` — Approve/reject/review station updates.
- `GET /admin/ai-settings` & `PATCH /admin/ai-settings` — Provider/prompt/limit management (API keys remain server-side).
- `GET /admin/audit-logs` — Security audit trail.

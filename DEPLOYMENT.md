# StockLedger Deployment Guide
1. **Backend (`:4009`):** `cd backend && npm install && npm run db:migrate:local && npm run db:seed && npm run start:dev`
2. **React/Vite POS (`:3009`):** `cd web && npm install && npm run dev`
3. **Production Docker:** `docker compose up --build -d`

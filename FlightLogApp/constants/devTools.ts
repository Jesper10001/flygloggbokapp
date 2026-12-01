// Utvecklarverktygen i Inställningar syns bara för utvecklarens profil (services/devUser.ts, 2026-12-01). Förut:
// bara i TestFlight-bygget (kanalen preview). Nu i alla byggen, men aldrig för någon annan profil.
export { useDevUserStore, isDevUser, refreshDevUser } from '../services/devUser';

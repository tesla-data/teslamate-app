-- Run with psql autocommit enabled so TeslaMate can continue recording.
CREATE INDEX CONCURRENTLY IF NOT EXISTS tm_app_states_car_start
    ON public.states (car_id, start_date);
CREATE INDEX CONCURRENTLY IF NOT EXISTS tm_app_drives_car_start_id
    ON public.drives (car_id, start_date, id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS tm_app_drives_car_end_id
    ON public.drives (car_id, end_date, id) WHERE end_date IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS tm_app_charging_processes_car_start_id
    ON public.charging_processes (car_id, start_date, id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS tm_app_charging_processes_car_end_id
    ON public.charging_processes (car_id, end_date, id) WHERE end_date IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS tm_app_updates_car_start_id
    ON public.updates (car_id, start_date, id);

-- First powered sample for charger type, last valid sample for battery health.
CREATE INDEX CONCURRENTLY IF NOT EXISTS tm_app_charges_session_date_id
    ON public.charges (charging_process_id, date, id);
-- Individual drives include streaming positions as well as complete samples.
CREATE INDEX CONCURRENTLY IF NOT EXISTS tm_app_positions_drive_date_id
    ON public.positions (drive_id, date, id) WHERE drive_id IS NOT NULL;

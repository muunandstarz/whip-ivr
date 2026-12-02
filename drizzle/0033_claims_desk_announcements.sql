-- Additive only: preserve every existing announcement and its publishing window.
ALTER TABLE `dashboard_announcements` ADD COLUMN `category` enum('whats_new','birthday','holiday','new_hire','mvp','daily') NOT NULL DEFAULT 'whats_new';

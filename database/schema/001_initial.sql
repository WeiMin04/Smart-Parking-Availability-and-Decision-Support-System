-- Active: 1787899292913@@127.0.0.1@3306@smart_parking
CREATE DATABASE IF NOT EXISTS smart_parking;
USE smart_parking;

CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('driver', 'admin') NOT NULL DEFAULT 'driver',
  usual_mall_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE malls (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  address VARCHAR(255) NOT NULL,
  city VARCHAR(100) NOT NULL,
  opening_hours VARCHAR(100) NULL,
  description TEXT NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users
  ADD CONSTRAINT fk_users_usual_mall
  FOREIGN KEY (usual_mall_id) REFERENCES malls(id)
  ON DELETE SET NULL;

CREATE TABLE parking_facilities (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  mall_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  total_bays INT UNSIGNED NULL,
  rate_description VARCHAR(255) NULL,
  operating_hours VARCHAR(100) NULL,
  layout_description VARCHAR(180) NULL,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  CONSTRAINT fk_parking_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE
);

CREATE TABLE interaction_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  mall_id BIGINT UNSIGNED NOT NULL,
  interaction_type ENUM('search', 'view', 'navigation', 'favourite') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_interaction_mall_time (mall_id, created_at),
  INDEX idx_interaction_user_time (user_id, created_at),
  CONSTRAINT fk_log_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_log_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE
);

CREATE TABLE notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  mall_id BIGINT UNSIGNED NOT NULL,
  message VARCHAR(500) NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_mall FOREIGN KEY (mall_id) REFERENCES malls(id) ON DELETE CASCADE
);

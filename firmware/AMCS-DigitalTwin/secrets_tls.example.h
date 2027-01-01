#pragma once
// Copy this file to `secrets_tls.h` (gitignored) and populate real credentials locally.
// Never commit `secrets_tls.h`, `.crt`, `.key`, or `.pem` files.

#define MQTT_TLS_ENABLED true
static const char* MQTT_DEFAULT_BROKER = "YOUR_EMQX_BROKER_IP";
static const uint16_t MQTT_DEFAULT_PORT = 8883;
static const char* MQTT_USER = "YOUR_MQTT_USER";
static const char* MQTT_PASS = "YOUR_MQTT_PASS";

static const char CA_CERT[] PROGMEM = R"EOF(
-----BEGIN CERTIFICATE-----
YOUR_CA_CERT_HERE
-----END CERTIFICATE-----
)EOF";

static const char CLIENT_CERT[] PROGMEM = R"EOF(
-----BEGIN CERTIFICATE-----
YOUR_CLIENT_CERT_HERE
-----END CERTIFICATE-----
)EOF";

static const char CLIENT_KEY[] PROGMEM = R"EOF(
-----BEGIN PRIVATE KEY-----
YOUR_CLIENT_PRIVATE_KEY_HERE
-----END PRIVATE KEY-----
)EOF";

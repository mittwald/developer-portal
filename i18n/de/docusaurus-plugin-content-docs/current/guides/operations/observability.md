---
title: Logs und Metriken an Grafana senden
sidebar_label: Observability
tags:
  - Containers
  - Logging
  - Metrics
  - Monitoring
description: |
  Erfahre, wie du die Logs und Metriken der Workloads in deinem mittwald-Projekt
  mit einem Grafana-Alloy-Container als Collector an Grafana Cloud oder an ein
  eigenes Loki und Prometheus sendest.
---

Container auf der mittwald-Plattform schreiben ihre Ausgabe nach `stdout` und `stderr`. Die Plattform fängt diese Ausgabe ab und stellt sie im mStudio und über den Befehl [`mw container logs`](/docs/v2/cli/reference/container/) bereit. Für spontanes Debugging ist das praktisch, deckt aber nicht alles ab, wofür du Telemetrie brauchen könntest: über mehrere Container hinweg suchen, Daten über Wochen oder Monate aufbewahren, Dashboards bauen oder alarmiert werden, wenn sich Fehler häufen oder eine Queue vollläuft.

Dafür brauchst du einen eigenen Observability-Stack. Diese Anleitung zeigt dir, wie du sowohl **Logs** als auch **Metriken** mit einem einzigen Collector dorthin sendest: [Grafana Alloy](https://grafana.com/docs/alloy/latest/), dem OpenTelemetry-basierten Collector von Grafana, der als gewöhnlicher Container in deinem Projekt läuft. Ziel kann [Grafana Cloud](https://grafana.com/products/cloud/) sein, die gehostete Variante des Grafana-Stacks, oder ein [Loki](https://grafana.com/oss/loki/) und [Prometheus](https://prometheus.io/), das du selbst betreibst. Grafana Cloud bietet einen kostenlosen Tarif, der für kleine Setups ausreicht; die aktuellen Limits findest du auf der [Preisseite von Grafana Cloud](https://grafana.com/pricing/).

Es geht hier um die Telemetrie, die deine eigenen Workloads erzeugen. Die CPU- und Speicherauslastung deiner Apps erfasst die Plattform bereits selbst, und du kannst sie über die [Metrik-API](/docs/v2/api/howtos/query-usage-metrics) abfragen; dafür brauchst du keinen Collector. Für Profiling von PHP-Anwendungen auf Request-Ebene siehe [PHP-Anwendungen mit Tideways profilen](/docs/v2/guides/operations/tideways-profiling).

:::caution Logs sind personenbezogene Daten

Anwendungs- und Access-Logs enthalten regelmäßig personenbezogene Daten, etwa IP-Adressen, User-Agents oder Benutzernamen. Bevor du sie an einen Drittanbieter weiterleitest, stelle sicher, dass ein Auftragsverarbeitungsvertrag mit Grafana Labs besteht, und wähle beim Anlegen deines Grafana-Cloud-Stacks eine EU-Region.

:::

## Wie das funktioniert {#how-it-works}

Ein Alloy-Container sammelt beide Signale, jedes auf seine eigene Weise:

1. **Logs** kommen aus dem Dateisystem des Projekts. Die Plattform schreibt die Ausgabe jedes Containers in deinem Projekt in eine Logdatei unterhalb von `/var/log/container/`. Du bindest den Projektpfad `/var/log` in den Alloy-Container ein, und Alloy liest die Dateien fortlaufend mit, versieht sie mit Labels, die aus den Dateipfaden abgeleitet sind, und schickt die Zeilen an Loki.
2. **Metriken** werden über das Netzwerk abgefragt (Scraping). Alloy ruft in einem festen Intervall die `/metrics`-Endpunkte der Workloads in deinem Projekt auf und schickt das Ergebnis per Remote Write an Prometheus. Für Workloads, die kein Prometheus sprechen, etwa Datenbanken, betreibt Alloy den passenden Exporter selbst.

```mermaid
graph LR
    subgraph project["Dein mittwald-Projekt"]
        WORKLOADS["Container und Apps"]
        LOGFILES[("/var/log/container/")]
        ALLOY["Grafana Alloy"]
    end

    subgraph backend["Grafana Cloud oder dein eigener Stack"]
        LOKI["Loki"]
        PROM["Prometheus"]
    end

    WORKLOADS -->|"stdout/stderr"| LOGFILES
    LOGFILES -->|"mitgelesen"| ALLOY
    ALLOY -->|"fragt /metrics ab"| WORKLOADS
    ALLOY -->|"Logs"| LOKI
    ALLOY -->|"Metriken"| PROM
```

Weil Alloy die Logs aus dem Dateisystem des Projekts liest und nicht aus den Containern selbst, deckt ein einziger Alloy-Container alle Container im Projekt ab, auch solche, die du später hinzufügst. Das Scraping ist der Teil, den du erweiterst, wenn neue Workloads dazukommen.

Die folgenden Schritte bauen das Setup in dieser Reihenfolge auf: zuerst die Ziele, dann ein Konfigurationsgerüst, dann ein Schritt pro Signal. Wenn dich nur eines der beiden Signale interessiert, überspringe den Schritt für das andere; nichts Späteres hängt davon ab.

## Voraussetzungen {#prerequisites}

Für diese Anleitung benötigst du:

- Ein mittwald-Projekt mit einem Tarif, der [Container-Workloads](/docs/v2/platform/workloads/containers) unterstützt
- Ein Ziel für die Daten: entweder einen [Grafana-Cloud](https://grafana.com/products/cloud/)-Account oder ein eigenes Loki und Prometheus (siehe [Schritt 1](#destinations))
- Die **mittwald CLI** (`mw`), installiert und angemeldet (siehe [CLI-Dokumentation](/docs/v2/cli/))
- SSH- oder SFTP-Zugriff auf dein Projekt, um die Konfigurationsdatei abzulegen (siehe [Die Konfiguration hochladen](#config-upload))

## Schritt 1: Die Ziele vorbereiten {#destinations}

Alloy schreibt Logs an jeden Loki-kompatiblen Endpunkt und Metriken an jeden Endpunkt, der Prometheus Remote Write annimmt. Für welche Variante du dich auch entscheidest, am Ende hast du dieselben Werte: eine Push-URL pro Signal und Zugangsdaten, falls der Endpunkt welche verlangt. Diese übergibst du in [Schritt 5](#deploy) als Umgebungsvariablen an den Container.

Die beiden Ziele sind voneinander unabhängig. Logs an Grafana Cloud zu senden und Metriken in einem eigenen Prometheus zu behalten, ist eine völlig legitime Kombination.

### Option A: Grafana Cloud {#destinations-cloud}

Grafana Cloud authentifiziert Schreibzugriffe mit einem **Access Policy Token**. Access Policies verwaltest du im Grafana-Cloud-Portal, nicht in deiner Grafana-Instanz. Eine Policy und ein Token decken beide Signale ab.

1. Öffne `https://grafana.com/orgs/<your-org>/access-policies` in deinem Browser, wobei `<your-org>` der Name deiner Grafana-Cloud-Organisation ist.
2. Klicke auf **"New access policy"**.
3. Gib der Policy einen Namen (zum Beispiel `mittwald-telemetry`), wähle den Stack, für den sie gelten soll, und vergib folgende Scopes:
   - `logs:write`, um Logs in Loki zu schreiben
   - `metrics:write`, um Metriken in Prometheus zu schreiben
4. Klicke auf **"Create access policy"**.
5. Die neue Policy erscheint nun in der Liste. Klicke dort auf **"Add token"**, gib dem Token einen Namen, setze optional ein Ablaufdatum und bestätige.
6. Kopiere das Token. Es beginnt mit `glc_` und wird nur ein einziges Mal angezeigt.

Schlage anschließend die Endpunkte und User-IDs nach, die zu dem Token gehören:

1. Öffne `https://grafana.com/orgs/<your-org>/stacks` und wähle deinen Stack aus.
2. Die Seite des Stacks listet seine Komponenten auf. Öffne die Details der **Loki**-Instanz und notiere dir ihre **URL** und die numerische **User-ID**.
3. Mach dasselbe für die **Prometheus**-Instanz.
4. In der **Grafana**-Instanz auf derselben Seite fragst du später beide Signale ab.

Am Ende solltest du diese sechs Werte haben. Das Token dient für beide Endpunkte als Passwort; die Benutzernamen unterscheiden sich, weil jede Instanz ihre eigene numerische ID hat:

```shell
# Loki (Logs)
LOKI_URL=https://logs-prod-XXX.grafana.net/loki/api/v1/push
LOKI_USER=XXXXXXX
LOKI_PASSWORD=glc_XXX

# Prometheus (Metriken)
PROM_URL=https://prometheus-prod-XX-prod-REGION.grafana.net/api/prom/push
PROM_USER=XXXXXXX
PROM_PASSWORD=glc_XXX
```

:::note

Alloy braucht die vollständigen Push-Endpunkte, wie oben gezeigt. Je nachdem, wo im Portal du sie abliest, bekommst du stattdessen die Basis-URL einer Instanz. Hänge in dem Fall selbst `/loki/api/v1/push` an die Loki-URL und `/api/prom/push` an die Prometheus-URL an.

:::

:::caution

Mit dem Access Policy Token kann in deinen Grafana-Cloud-Stack geschrieben werden. Halte es aus der Versionskontrolle heraus und lege es nicht in einem Verzeichnis ab, das von einem Webserver ausgeliefert wird. Wenn du vermutest, dass es nach außen gelangt ist, lösche es in den Einstellungen der Access Policy und lege ein neues an.

:::

### Option B: Eigenes Loki und Prometheus {#destinations-self-hosted}

Wenn du den Stack selbst betreibst, brauchst du einen Push-Endpunkt pro Signal.

**Loki** nimmt Schreibzugriffe unter der Basis-URL der Instanz plus `/loki/api/v1/push` an:

```shell
# Loki (Logs)
LOKI_URL=https://loki.example.com/loki/api/v1/push

# Nur, wenn dein Loki hinter Basic Authentication liegt
LOKI_USER=alloy
LOKI_PASSWORD=your_secret_password
```

Zwei Dinge solltest du prüfen, bevor du weitermachst:

- **Authentifizierung.** Ein nacktes Loki hat keine eigene Authentifizierung und wird üblicherweise durch einen vorgeschalteten Reverse Proxy geschützt. Mach niemals ein Loki ohne Authentifizierung aus dem Internet erreichbar: Wer es findet, kann hineinschreiben und alles lesen, was darin liegt.
- **Mandantenfähigkeit.** Wenn dein Loki mit `auth_enabled: true` läuft, muss jeder Schreibzugriff eine Tenant-ID mitbringen. Alloy sendet sie für dich, wenn du in der Konfiguration `tenant_id` setzt (siehe [In eigene Endpunkte schreiben](#config-self-hosted)).

**Prometheus** nimmt Remote Write unter `/api/v1/write` an, aber nur, wenn es mit dem Flag `--web.enable-remote-write-receiver` gestartet wurde:

```shell
# Prometheus (Metriken)
PROM_URL=https://prometheus.example.com/api/v1/write

# Nur, wenn dein Prometheus hinter Basic Authentication liegt
PROM_USER=alloy
PROM_PASSWORD=your_secret_password
```

:::caution Prometheus lehnt Remote Write standardmäßig ab

Ein Prometheus in der Standardkonfiguration beantwortet Remote-Write-Requests mit `404 remote write receiver needs to be enabled`, bis es mit `--web.enable-remote-write-receiver` gestartet wird. Das ist ein Kommandozeilen-Flag und keine Einstellung in der `prometheus.yml`; ein Neuladen der Konfiguration reicht also nicht, der Prozess muss neu gestartet werden.

Beachte außerdem, dass sich der Pfad von dem in Grafana Cloud unterscheidet: `/api/v1/write` für Prometheus, `/api/prom/push` für Grafana Cloud.

:::

Empfänger, die für die Datenaufnahme gebaut sind, etwa [Mimir](https://grafana.com/oss/mimir/), [Thanos](https://thanos.io/) oder [VictoriaMetrics](https://victoriametrics.com/), nehmen Remote Write ohne dieses Flag an und sind die bessere Wahl, wenn du Daten aus mehr als einer Handvoll Projekte sammelst.

:::note Betreibe deinen Stack woanders

Loki und Prometheus gibt es beide als Container-Images. Technisch ist es also möglich, sie im selben mittwald-Projekt zu betreiben wie die Workloads, die sie beobachten. Wir raten davon ab: Ein Telemetriespeicher, der das Schicksal des beobachteten Systems teilt, nützt genau in den Störungen wenig, für die du ihn vorhältst. Ist das Projekt nicht verfügbar, sind es auch die Daten, die erklären würden, warum.

Betreibe sie getrennt davon: in einem anderen Projekt, bei einem anderen Anbieter oder auf deiner eigenen Infrastruktur.

:::

## Schritt 2: Die Grundkonfiguration {#config}

Alloy wird über eine Datei `config.alloy` konfiguriert. Lege sie lokal an und ergänze sie in den nächsten beiden Schritten; die fertige Datei lädst du in [Schritt 5](#config-upload) in das Dateisystem des Projekts hoch.

Beginne mit den beiden Endpunkten. Alles, was du in den folgenden Schritten hinzufügst, leitet in eine dieser beiden Komponenten weiter; sie bilden also das Rückgrat der Datei:

```hcl title="config.alloy"
// Grafana Alloy — Telemetrie-Erfassung für ein mittwald-Projekt
//
// Zugangsdaten werden aus der Umgebung gelesen; siehe Container-Setup unten.

// Wohin die Logs gehen
loki.write "default" {
  endpoint {
    url = sys.env("LOKI_URL")

    basic_auth {
      username = sys.env("LOKI_USER")
      password = sys.env("LOKI_PASSWORD")
    }
  }
}

// Wohin die Metriken gehen
prometheus.remote_write "default" {
  // Wird an jede Metrik gehängt, damit du Projekte auseinanderhalten kannst.
  // Es ist dasselbe `host`-Label, das die Log-Pipeline setzt; so lassen sich
  // Logs und Metriken in einem Dashboard nebeneinanderstellen.
  external_labels = {
    host = sys.env("ALLOY_HOSTNAME"),
  }

  endpoint {
    url = sys.env("PROM_URL")

    basic_auth {
      username = sys.env("PROM_USER")
      password = sys.env("PROM_PASSWORD")
    }
  }
}
```

Wenn du nur eines der beiden Signale erfasst, lass die andere Komponente weg und entferne auch ihre Umgebungsvariablen aus dem Container-Setup, wie in [Schritt 5](#deploy-stack) beschrieben.

### In eigene Endpunkte schreiben {#config-self-hosted}

Für eigene Endpunkte ändern sich nur die beiden `endpoint`-Blöcke. Ohne Authentifizierung lässt du `basic_auth` komplett weg:

```hcl title="config.alloy (Auszug)"
loki.write "default" {
  endpoint {
    url = sys.env("LOKI_URL")
  }
}
```

Wenn dein Loki im mandantenfähigen Modus läuft (`auth_enabled: true`), gib den Tenant an, in den die Logs geschrieben werden sollen. Alloy sendet ihn als `X-Scope-OrgID`-Header:

```hcl title="config.alloy (Auszug)"
loki.write "default" {
  endpoint {
    url       = sys.env("LOKI_URL")
    tenant_id = "my-tenant"
  }
}
```

Die Referenzen zu [`loki.write`](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.write/) und [`prometheus.remote_write`](https://grafana.com/docs/alloy/latest/reference/components/prometheus/prometheus.remote_write/) dokumentieren die übrigen Optionen, darunter Authentifizierung per Bearer Token und `tls_config` für eine private Zertifizierungsstelle.

## Schritt 3: Container-Logs erfassen {#logs}

### Wo die Logdateien liegen {#logs-source}

Die Plattform schreibt die Ausgabe jedes Containers in deinem Projekt in eine Datei im Dateisystem des Projekts:

```text
/var/log/container/<stack-id>/<container-name>-<container-id>.log
```

Von allein sieht Alloy diese Dateien nicht. Sichtbar werden sie im Alloy-Container erst, wenn du **den Projektpfad `/var/log` in den Container einbindest**. Diese Anleitung bindet ihn unter `/mnt/logs` ein; von dort liest die Pipeline weiter unten. Die Einbindung richtest du ein, wenn du den Container in [Schritt 5](#deploy) bereitstellst:

- In einer Compose-Datei ist das der Volume-Eintrag `/var/log:/mnt/logs`.
- Im mStudio fügst du ein Volume hinzu, wählst als Quelle einen **Projektpfad** (statt ein neues Volume anzulegen), trägst `/var/log` als Pfad im Projekt und `/mnt/logs` als **Pfad im Container** ein.

Falls du noch nicht mit dateibasierter Log-Erfassung in Alloy gearbeitet hast: Das Tutorial [Use Grafana Alloy to send logs to Loki](https://grafana.com/docs/alloy/latest/tutorials/send-logs-to-loki/) und die Referenzen zu [`local.file_match`](https://grafana.com/docs/alloy/latest/reference/components/local/local.file_match/) und [`loki.source.file`](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.source.file/) erklären die Bausteine, die unten zum Einsatz kommen.

### Die Log-Pipeline {#logs-pipeline}

Diese Pipeline liest die Logdateien fortlaufend mit und leitet sie an die `loki.write`-Komponente aus [Schritt 2](#config) weiter. Hänge sie an die `config.alloy` an:

```hcl title="config.alloy (Fortsetzung)"
// Beobachtet: /mnt/logs/container/<stack-id>/<container-name>-<container-id>.log
// Labels:     job="container-logs", stack=<stack-id>, container=<container-name>,
//             container_id=<container-id>, host=$ALLOY_HOSTNAME

// 1. Discovery — den Glob in ein Ziel pro Logdatei auflösen
local.file_match "container_logs" {
  path_targets = [{
    "__path__" = "/mnt/logs/container/*/*.log",
  }]

  // Wie oft das Dateisystem nach neuen und entfernten Dateien durchsucht wird.
  sync_period = "15s"
}

// 2. Labels — Stack, Container-Name und Container-ID aus dem Pfad ableiten.
//    Relabel-Regexe sind vollständig verankert und müssen den ganzen Pfad treffen.
discovery.relabel "container_logs" {
  targets = local.file_match.container_logs.targets

  // /mnt/logs/container/<stack-id>/whatever.log -> stack="<stack-id>"
  rule {
    action        = "replace"
    source_labels = ["__path__"]
    regex         = "/mnt/logs/container/([^/]+)/[^/]+\\.log"
    target_label  = "stack"
    replacement   = "$1"
  }

  // Der Dateiname enthält beide Kennungen, zum Beispiel my-app-c-XXXXXX.log;
  // derselbe Regex liefert also den Namen in $1 und die ID in $2.
  rule {
    action        = "replace"
    source_labels = ["__path__"]
    regex         = "/mnt/logs/container/[^/]+/(.+)-(c-[^/-]+)\\.log"
    target_label  = "container"
    replacement   = "$1"
  }

  rule {
    action        = "replace"
    source_labels = ["__path__"]
    regex         = "/mnt/logs/container/[^/]+/(.+)-(c-[^/-]+)\\.log"
    target_label  = "container_id"
    replacement   = "$2"
  }

  rule {
    action       = "replace"
    target_label = "job"
    replacement  = "container-logs"
  }

  // constants.hostname ist in Docker die Container-ID; der echte Hostname
  // kommt deshalb über die Umgebung.
  rule {
    action       = "replace"
    target_label = "host"
    replacement  = sys.env("ALLOY_HOSTNAME")
  }
}

// 3. Mitlesen — Leseposition liegt in --storage.path (dieses Volume persistieren!)
loki.source.file "container_logs" {
  targets    = discovery.relabel.container_logs.output
  forward_to = [loki.process.container_logs.receiver]

  // false = vorhandene Dateien beim ersten Auftauchen von Anfang an lesen.
  // Setze das auf true, wenn dich nur neue Zeilen interessieren und du einen
  // großen initialen Backfill vermeiden willst.
  tail_from_end = false
}

// 4. Verarbeitung
loki.process "container_logs" {
  forward_to = [loki.write.default.receiver]

  // `filename` entspricht 1:1 `container` und erhöht nur die Label-Kardinalität.
  stage.label_drop {
    values = ["filename"]
  }
}
```

Die Pipeline liest sich von oben nach unten: `local.file_match` löst den Glob in ein Ziel pro Logdatei auf, `discovery.relabel` versieht diese Ziele mit Labels, `loki.source.file` liest sie fortlaufend mit, und `loki.process` räumt die Labels auf, bevor die Zeilen an `loki.write` gehen.

:::note Halte die Anzahl der Labels klein

Loki legt für jede Kombination von Label-Werten einen eigenen Stream an, und viele Streams machen Abfragen langsamer und in Grafana Cloud deine Rechnung höher. Labels, die stabil sind und wenige verschiedene Werte haben (`job`, `stack`, `container`, `container_id`, `host`), eignen sich gut; `container` und `container_id` entsprechen sich 1:1, beide mitzuführen kostet also nichts extra. Mach niemals Werte, die sich pro Request ändern, etwa Request-IDs, URLs oder User-IDs, zu Labels; frage sie stattdessen mit einem [LogQL-Filterausdruck](https://grafana.com/docs/loki/latest/query/log_queries/) ab.

:::

## Schritt 4: Metriken erfassen {#metrics}

Metriken funktionieren andersherum: Statt Dateien zu lesen, ruft Alloy deine Workloads über das Netzwerk auf und leitet das Ergebnis an die `prometheus.remote_write`-Komponente aus [Schritt 2](#config) weiter.

### Eigene Workloads abfragen {#metrics-scrape}

Alles in deinem Projekt, was einen Prometheus-Endpunkt anbietet, kann direkt abgefragt werden. Zwei Eigenschaften der Plattform bestimmen, wie das Ziel geschrieben wird:

- Der **interne DNS-Name** eines Containers ist sein Service-Key in der Compose-Datei, oder der in einen Slug umgewandelte Name, wenn du ihn im mStudio angelegt hast. Ein Container namens `My app` ist als `my-app` erreichbar. Siehe [Netzwerkverbindungen zwischen Containern und Apps](/docs/v2/platform/workloads/containers#stack-network-connectivity).
- Der **Port muss veröffentlicht sein**, also in der `ports`-Deklaration des Containers stehen. Ein nicht veröffentlichter Port ist von anderen Containern aus nicht erreichbar, nicht einmal innerhalb desselben Projekts. Das Veröffentlichen macht nichts aus dem Internet erreichbar: Die Network Policies der Plattform halten den Port innerhalb des Projekts.

Damit ist ein Scrape-Ziel einfach `<service-name>:<port>`:

```hcl title="config.alloy (Fortsetzung)"
prometheus.scrape "workloads" {
  targets = [
    {
      "__address__" = "my-app:8080",
      "container"   = "my-app",
    },
    {
      // Abweichender Metrik-Pfad, falls deine App einen verwendet
      "__address__"      = "worker:9100",
      "__metrics_path__" = "/internal/metrics",
      "container"        = "worker",
    },
  ]

  forward_to      = [prometheus.remote_write.default.receiver]
  job_name        = "workloads"
  scrape_interval = "60s"
}
```

Das zusätzliche `container`-Label lohnt sich: Es ist dasselbe Label, das die Log-Pipeline aus dem Namen der Logdatei ableitet, sodass ein Dashboard Logs und Metriken eines Workloads nebeneinanderstellen kann. `metrics_path` ist standardmäßig `/metrics`, `scrape_interval` standardmäßig `60s`.

:::note Scrape-Intervall und Kosten

Jede Abfrage jeder Zeitreihe ist ein Datenpunkt. Halbierst du das Intervall, verdoppelt sich das Datenvolumen, und in Grafana Cloud bezahlst du genau nach der Anzahl aktiver Zeitreihen und den Datenpunkten pro Minute. `60s` ist ein guter Standard; geh nur für die paar Metriken darunter, bei denen du die Auflösung wirklich brauchst.

:::

:::caution Managed Apps sind ein Sonderfall

PHP-, Node.js- und Python-Apps sind aus einem Container heraus unter `<app-short-id>:8080` erreichbar, aber der Request wird nur dann an die App geleitet, wenn sein `Host`-Header zu einem der virtuellen Hosts der App passt. Aus demselben Grund schreibt das [Caching-Proxy-Setup](/docs/v2/platform/workloads/varnish) diesen Header um. Eine Managed App direkt abzufragen, ist deshalb fehleranfällig.

Wenn deine App Metriken anbietet, ist der zuverlässigere Weg, sie über einen eigenen virtuellen Host als `https://<hostname>/metrics` abzufragen. Beachte, dass eine Managed App nur einen Port bedient und dieser Pfad deshalb öffentlich erreichbar ist: Schütze ihn mit einer Authentifizierung und übergib Alloy die Zugangsdaten mit einem `basic_auth`-Block in `prometheus.scrape`.

:::

### Exporter für Workloads, die kein Prometheus sprechen {#metrics-exporters}

Datenbanken und ähnliche Dienste haben keinen eigenen `/metrics`-Endpunkt. Alloy bringt die gängigen Prometheus-Exporter mit, sodass du dafür keinen Sidecar-Container brauchst: Der Exporter läuft innerhalb von Alloy und stellt seine Ziele für `prometheus.scrape` bereit.

Ein MariaDB- oder MySQL-Container ist innerhalb des Projekts unter `mysql://mariadb:3306` erreichbar (siehe [MariaDB-Anleitung](/docs/v2/platform/databases/mariadb)). Einen Exporter daran anzubinden, sieht so aus:

```hcl title="config.alloy (Fortsetzung)"
prometheus.exporter.mysql "mariadb" {
  data_source_name = sys.env("MYSQL_EXPORTER_DSN")
}

prometheus.scrape "mariadb" {
  targets         = prometheus.exporter.mysql.mariadb.targets
  forward_to      = [prometheus.remote_write.default.receiver]
  job_name        = "mariadb"
  scrape_interval = "60s"
}
```

Den Data Source Name legst du in der `.env`-Datei ab statt in der Konfiguration:

```shell title=".env"
MYSQL_EXPORTER_DSN=exporter:your_secret_password@(mariadb:3306)/
```

Die anderen Exporter folgen demselben Muster. [`prometheus.exporter.postgres`](https://grafana.com/docs/alloy/latest/reference/components/prometheus/prometheus.exporter.postgres/) erwartet eine Liste in `data_source_names` (`postgresql://exporter:password@postgresql:5432/mydb?sslmode=disable`), und [`prometheus.exporter.redis`](https://grafana.com/docs/alloy/latest/reference/components/prometheus/prometheus.exporter.redis/) erwartet `redis_addr` sowie optional `redis_user` und `redis_password`. Die vollständige Liste findest du in der [Komponentenreferenz von Alloy](https://grafana.com/docs/alloy/latest/reference/components/).

:::caution Gib dem Exporter einen eigenen Datenbankbenutzer

Verwende nicht die Root- oder Anwendungszugangsdaten. Lege einen eigenen Benutzer mit den geringsten Rechten an, die der Exporter braucht. Für MySQL und MariaDB sind das `PROCESS`, `REPLICATION CLIENT` und `SELECT`:

```sql
CREATE USER 'exporter'@'%' IDENTIFIED BY 'your_secret_password' WITH MAX_USER_CONNECTIONS 3;
GRANT PROCESS, REPLICATION CLIENT, SELECT ON *.* TO 'exporter'@'%';
```

:::

:::note Managed Redis ist kein Container

Die [Redis-Dokumentation](/docs/v2/platform/databases/redis) beschreibt die _verwaltete_ Redis-Datenbank, die nicht Teil deines Container-Stacks ist. Hostname und Port stammen aus dem mStudio oder der API, nicht aus einem Service-Namen; verwende diese in `redis_addr`.

:::

### Die eigenen Metriken von Alloy {#metrics-self}

Auch der Collector ist ein Workload, und zwar der, den du dir ansehen willst, wenn keine Daten mehr ankommen. Dieser Block sendet die internen Metriken von Alloy (gesendete und verworfene Bytes, Leseposition pro Datei, Schreibfehler) an Prometheus:

```hcl title="config.alloy (Fortsetzung)"
prometheus.exporter.self "alloy" {}

prometheus.scrape "alloy" {
  targets         = prometheus.exporter.self.alloy.targets
  forward_to      = [prometheus.remote_write.default.receiver]
  job_name        = "integrations/alloy"
  scrape_interval = "60s"
}
```

Für die eigene Log-Ausgabe von Alloy brauchst du keine zusätzliche Konfiguration. Sie geht wie bei jedem anderen Container nach `stderr`, die Pipeline aus [Schritt 3](#logs) erfasst sie also bereits; du findest sie mit `{job="container-logs", container="alloy"}`.

## Schritt 5: Den Collector bereitstellen {#deploy}

Der Container verwendet das Image [`grafana/alloy`](https://hub.docker.com/r/grafana/alloy) von Docker Hub und braucht drei Volumes. Zwei davon sind Pfade im Dateisystem des Projekts; nur das dritte ist ein eigenes Volume:

| Quelle         | Typ          | Mount Point           | Zweck                                                                                  |
| -------------- | ------------ | --------------------- | -------------------------------------------------------------------------------------- |
| `/files/alloy` | Projektpfad  | `/etc/alloy`          | Die Konfigurationsdatei aus [Schritt 2](#config)                                       |
| `/var/log`     | Projektpfad  | `/mnt/logs`           | Die Logdateien der Container (siehe [Schritt 3](#logs-source))                         |
| `alloy-data`   | Neues Volume | `/var/lib/alloy/data` | Die Positionsdatei von Alloy, damit es nach einem Neustart dort weitermacht, wo es war |

:::caution Persistiere das Daten-Volume

Ohne das Volume `alloy-data` verliert Alloy den Überblick darüber, wie weit es jede Logdatei bereits gelesen hat. Nach jedem Neustart finge es wieder von vorn an. Das dupliziert Logzeilen in Loki und kann einen beträchtlichen Backfill erzeugen, der in Grafana Cloud teuer wird.

:::

### Die Konfiguration hochladen {#config-upload}

Der Container liest seine Konfiguration aus dem Dateisystem des Projekts; die Datei muss also dort liegen, bevor der Container startet. Lade die vollständige `config.alloy` mit allem, was du in den Schritten [3](#logs) und [4](#metrics) angehängt hast, in das Verzeichnis `/files/alloy` hoch, das im Container unter `/etc/alloy` eingebunden wird.

Mit deinem eigenen mStudio-Account kannst du dich per SSH und SFTP mit dem Dateisystem des Projekts verbinden. Der Benutzername für eine solche Verbindung setzt sich aus deiner mStudio-E-Mail-Adresse und der Kurz-ID der Ressource zusammen, mit der du dich verbinden willst:

- `<your-email>@<project-short-id>@<ssh-host>` verbindet dich mit dem **Projekt**; das ist die Verbindung, die du für `/files` brauchst
- `<your-email>@<container-short-id>@<ssh-host>` verbindet dich mit einem **Container**

Den SSH-Host und die Kurz-ID deines Projekts zeigt dir `mw project get`; `mw container list` listet die Kurz-IDs deiner Container auf. Zur Authentifizierung dient der SSH-Key oder das Passwort, das du in deinem mStudio-Account hinterlegt hast. Für eine interaktive Shell setzt [`mw project ssh`](/docs/v2/cli/reference/project/) die Verbindung für dich zusammen.

Lege das Verzeichnis an und lade die Datei hoch:

```shellsession title="Lokale Shell-Sitzung"
user@local $ sftp jane.doe@example.com@p-XXXXXX@ssh.example.project.host
sftp> mkdir /files/alloy
sftp> put config.alloy /files/alloy/config.alloy
```

`scp` funktioniert genauso:

```shellsession title="Lokale Shell-Sitzung"
user@local $ scp config.alloy \
  jane.doe@example.com@p-XXXXXX@ssh.example.project.host:/files/alloy/config.alloy
```

:::tip Die Konfiguration später ändern

Alloy übernimmt Änderungen an der Konfiguration nicht automatisch. Nachdem du `/files/alloy/config.alloy` ersetzt hast, starte den Container mit `mw container restart alloy` oder über das mStudio neu. Es lohnt sich, die Datei lokal im selben Verzeichnis wie deine `docker-compose.yml` aufzubewahren, damit beides an einem Ort liegt.

:::

### Den Stack bereitstellen {#deploy-stack}

Am bequemsten richtest du das mit dem [Befehl `mw stack deploy`](/docs/v2/cli/reference/stack/) ein, der mit Docker Compose kompatibel ist: Die Container-Definition bleibt in einer Datei, die du versionieren kannst, und die Zugangsdaten liegen in einer separaten `.env`-Datei daneben.

:::danger `mw stack deploy` ersetzt den gesamten Stack

`mw stack deploy` stellt in den Default-Stack deines Projekts bereit und gleicht ihn an die Compose-Datei an. Services, die nicht in der Datei stehen, werden aus dem Stack **entfernt**; das beträfe auch die Workloads, die du überwachen willst. Der Befehl fragt nach, bevor er Container löscht; bestätige diese Abfrage nur, wenn du sie wirklich löschen willst.

Wenn dein Default-Stack bereits Services enthält, stelle die Datei unten nicht für sich allein bereit. Füge den Service `alloy` und das Volume `alloy-data` in die Compose-Datei ein, aus der du deinen Stack ohnehin bereitstellst, und stelle diese bereit. Hast du deine bestehenden Container im mStudio oder mit `mw container run` angelegt und keine solche Datei, lege den Alloy-Container auf dieselbe Weise an (siehe [Weitere Wege, den Container anzulegen](#deploy-alternatives)). Die eigenständige Datei unten ist nur für einen Stack sicher, der noch leer ist.

:::

Lege für einen leeren Stack eine Datei `docker-compose.yml` mit folgendem Inhalt an:

```yaml title="docker-compose.yml"
services:
  alloy:
    image: grafana/alloy:v1.19.2
    restart: unless-stopped
    command:
      - run
      - --server.http.listen-addr=0.0.0.0:12345
      - --storage.path=/var/lib/alloy/data
      - /etc/alloy/config.alloy
    ports:
      - "12345:12345/tcp"
    environment:
      ALLOY_HOSTNAME: ${ALLOY_HOSTNAME}
      LOKI_URL: ${LOKI_URL}
      LOKI_USER: ${LOKI_USER}
      LOKI_PASSWORD: ${LOKI_PASSWORD}
      PROM_URL: ${PROM_URL}
      PROM_USER: ${PROM_USER}
      PROM_PASSWORD: ${PROM_PASSWORD}
      MYSQL_EXPORTER_DSN: ${MYSQL_EXPORTER_DSN}
    volumes:
      # Projektpfad: die Konfigurationsdatei, die du oben hochgeladen hast
      - /files/alloy:/etc/alloy
      # Projektpfad: die Logdateien der Container
      - /var/log:/mnt/logs
      # Positionsdatei. Ohne dieses Volume liest Alloy nach jedem Neustart
      # alle Logdateien wieder von vorn.
      - alloy-data:/var/lib/alloy/data
volumes:
  alloy-data: {}
```

Lege daneben eine `.env`-Datei mit den Werten aus [Schritt 1](#destinations) an, plus allem, was die Exporter brauchen:

```shell title=".env"
# Label-Wert, der dieses Projekt in Loki und Prometheus kennzeichnet
ALLOY_HOSTNAME=my-project

# Logs
LOKI_URL=https://logs-prod-XXX.grafana.net/loki/api/v1/push
LOKI_USER=XXXXXXX
LOKI_PASSWORD=glc_XXX

# Metriken
PROM_URL=https://prometheus-prod-XX-prod-REGION.grafana.net/api/prom/push
PROM_USER=XXXXXXX
PROM_PASSWORD=glc_XXX

# Exporter
MYSQL_EXPORTER_DSN=exporter:your_secret_password@(mariadb:3306)/
```

In Grafana Cloud enthalten `LOKI_PASSWORD` und `PROM_PASSWORD` beide dasselbe Access Policy Token; die Benutzernamen unterscheiden sich, weil jede Instanz ihre eigene numerische ID hat.

Wenn du eine Variable in der `.env`-Datei weglässt, entferne auch die zugehörige Zeile aus dem Abschnitt `environment` der Compose-Datei. Sonst wird sie als leerer String an den Container übergeben, und Alloy scheitert an einem Endpunkt, den es für konfiguriert hält. Das betrifft `LOKI_USER` und `LOKI_PASSWORD` bei Endpunkten ohne Authentifizierung (siehe [In eigene Endpunkte schreiben](#config-self-hosted)), die `PROM_*`-Variablen, wenn du keine Metriken erfasst, und `MYSQL_EXPORTER_DSN`, wenn du keinen Exporter betreibst.

Stelle den Stack anschließend bereit:

```shellsession title="Lokale Shell-Sitzung"
user@local $ mw stack deploy
```

Der Befehl liest die `docker-compose.yml` aus dem aktuellen Verzeichnis, löst die Variablen aus der `.env` auf (mit `--env-file` kannst du auf eine andere Datei verweisen) und stellt das Ergebnis in deinen Default-Stack bereit.

:::caution

Die `.env` enthält Zugangsdaten. Trage sie in deine `.gitignore` ein und committe nur die `docker-compose.yml`.

:::

:::note Die Image-Version festlegen

Das Beispiel legt das Image auf eine bestimmte Version fest. Wenn du lieber dem Tag `latest` folgst, denk daran, dass veränderliche Tags nicht automatisch neu gezogen werden: Verwende `mw container recreate --pull alloy` oder richte einen [regelmäßigen Update-Zeitplan](/docs/v2/platform/workloads/containers#update-schedule) für den Stack ein.

:::

### Weitere Wege, den Container anzulegen {#deploy-alternatives}

Den Stack oben kannst du genauso im mStudio (**"Container"** → **"Container erstellen"**) oder mit einem einzelnen [`mw container run`](/docs/v2/cli/reference/container/)-Befehl anlegen. Beide brauchen dieselben Zutaten: das Image `grafana/alloy:v1.19.2`, den Befehl `run --server.http.listen-addr=0.0.0.0:12345 --storage.path=/var/lib/alloy/data /etc/alloy/config.alloy`, die drei Volumes aus der [Tabelle oben](#deploy), die Umgebungsvariablen aus der `.env`-Datei und Port `12345`, wenn du die [Alloy-Oberfläche](#alloy-ui) erreichen willst. Bei `mw container run` ergänzt du `--create-volumes`, damit das benannte Volume `alloy-data` zusammen mit dem Container angelegt wird.

Achte im mStudio auf die Volume-Typen aus der Tabelle: `/files/alloy` und `/var/log` fügst du hinzu, indem du als Quelle einen **Projektpfad** wählst; nur `alloy-data` legst du als neues Volume an. Legst du für `/mnt/logs` versehentlich ein neues Volume an, startet Alloy zwar ohne Fehler, findet aber keine Logdateien zum Lesen.

Für dieses Setup ist die Compose-Datei meist die bessere Wahl: Sie hält die Zugangsdaten aus deiner Shell-History heraus, und nach einer Konfigurationsänderung ist das erneute Bereitstellen ein einziger Befehl.

## Schritt 6: Das Setup prüfen {#verification}

Prüfe zuerst, ob der Container gestartet ist und sich nicht über seine Konfiguration beschwert:

```shellsession title="Lokale Shell-Sitzung"
user@local $ mw container logs alloy
```

Bei einem fehlerfreien Start schreibt Alloy ein paar `level=info`-Zeilen und wird dann ruhig. Fehler zu einer fehlenden Konfigurationsdatei, einem nicht erreichbaren Endpunkt oder einem fehlschlagenden Scrape-Ziel tauchen hier sofort auf.

Frage dann beide Signale in Grafana ab. Öffne **Explore**, wähle die Loki-Datenquelle und führe aus:

```logql
{job="container-logs"}
```

Du solltest die Ausgabe deiner Container sehen, mit den Labels `stack`, `container`, `container_id` und `host`. Um auf einen einzelnen Container einzugrenzen, filtere nach seinem Namen:

```logql
{job="container-logs", container="my-app"}
```

Wechsle für die Metriken zur Prometheus-Datenquelle. Die Metrik `up` ist der schnellste Test, weil Alloy sie für jedes Scrape-Ziel erzeugt: `1` bedeutet, dass die letzte Abfrage erfolgreich war, `0`, dass das Ziel nicht erreichbar war:

```promql
up{host="my-project"}
```

Die eigenen Metriken von Alloy sind einen zweiten Blick wert, zum Beispiel die Anzahl der gesendeten Log-Einträge:

```promql
sum by (job) (rate(loki_write_sent_entries_total[5m]))
```

Die ersten Daten erscheinen meist innerhalb einer Minute. Wenn nichts auftaucht, sieh unter [Fehlerbehebung](#troubleshooting) nach.

### Die Alloy-Oberfläche ansehen {#alloy-ui}

Alloy bringt eine Weboberfläche mit, die jede Komponente der Pipeline, ihren Zustand und die gefundenen Ziele zeigt. Damit erkennst du am schnellsten, ob dein Glob überhaupt Dateien trifft und ob ein Scrape-Ziel antwortet. Das Veröffentlichen von Port `12345` macht sie nur innerhalb deines Projekts erreichbar; leite sie deshalb auf deinen lokalen Rechner weiter, um sie dir anzusehen:

```shellsession title="Lokale Shell-Sitzung"
user@local $ mw container port-forward alloy 12345
```

Die Oberfläche ist dann unter `http://localhost:12345` erreichbar.

:::caution

Die Weboberfläche von Alloy hat keine eigene Authentifizierung. Verbinde keine Domain mit Port `12345`; nutze Port-Forwarding, wenn du darauf zugreifen willst. Den Port innerhalb des Projekts zu veröffentlichen, ist unproblematisch: Die Network Policies der Plattform verhindern Zugriffe aus anderen Projekten oder aus dem Internet.

:::

## Den Collector erweitern {#extending}

### Weitere Logdateien {#other-logs}

Das Verzeichnis `/var/log` enthält mehr als die Container-Logs. PHP-Apps schreiben ihre Fehler zum Beispiel nach `/var/log/php_errors.log`. Öffne mit `mw project ssh` eine Shell im Projekt und sieh nach, was deines dort ablegt:

```shellsession title="SSH-Sitzung"
user@ssh $ ls -l /var/log/
```

Um diese Dateien ebenfalls zu versenden, füge der `config.alloy` eine zweite Log-Pipeline hinzu:

```hcl title="config.alloy (Auszug)"
local.file_match "app_logs" {
  path_targets = [{
    "__path__" = "/mnt/logs/*.log",
    "job"      = "app-logs",
    "host"     = sys.env("ALLOY_HOSTNAME"),
  }]

  sync_period = "15s"
}

loki.source.file "app_logs" {
  targets    = local.file_match.app_logs.targets
  forward_to = [loki.write.default.receiver]
}
```

In dieser Pipeline lohnt es sich, das Label `filename` zu behalten: Anders als in der Container-Pipeline unterscheidet es hier die einzelnen Dateien, und davon gibt es nur eine Handvoll. Für Logdateien, die an einer anderen Stelle im Dateisystem des Projekts liegen, bindest du dieses Verzeichnis ebenfalls in den Container ein und richtest einen weiteren `__path__` darauf.

Wenn deine Container strukturierte Logs ausgeben, lohnt es sich, sie in `loki.process` zu parsen: Ein [`stage.json`](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.process/#stagejson)-Block extrahiert Felder aus JSON-Zeilen, und [`stage.timestamp`](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.process/#stagetimestamp) sorgt dafür, dass Loki den Zeitstempel der Anwendung verwendet statt des Zeitpunkts, zu dem die Zeile gelesen wurde.

### Traces {#traces}

Traces sind das dritte Signal, das Alloy verarbeitet, und das Setup bleibt derselbe Container: [`otelcol.receiver.otlp`](https://grafana.com/docs/alloy/latest/reference/components/otelcol/otelcol.receiver.otlp/) nimmt OTLP-Daten deiner instrumentierten Anwendungen auf den Ports `4317` (gRPC) und `4318` (HTTP) an, und [`otelcol.exporter.otlphttp`](https://grafana.com/docs/alloy/latest/reference/components/otelcol/otelcol.exporter.otlphttp/) leitet sie weiter, mit Zugangsdaten aus einer `otelcol.auth.basic`-Komponente. Ziel ist ein eigenes Tempo oder das OTLP-Gateway von Grafana Cloud unter `https://otlp-gateway-<region>.grafana.net/otlp`, dessen Verbindungsdaten du im Cloud-Portal unter der Kachel **OpenTelemetry** findest. Veröffentliche die beiden Ports in der Compose-Datei, damit die anderen Workloads in deinem Projekt den Collector erreichen.

Deine Anwendungen zu instrumentieren, ist der größere Teil dieser Arbeit und nicht Gegenstand dieser Anleitung; siehe [Collect OpenTelemetry data](https://grafana.com/docs/alloy/latest/collect/opentelemetry-data/) in der Alloy-Dokumentation.

## Fehlerbehebung {#troubleshooting}

### Der Container startet nicht {#troubleshooting-start}

- Prüfe `mw container logs alloy` auf die genaue Fehlermeldung. Eine Meldung über eine fehlende oder nicht lesbare Konfigurationsdatei bedeutet, dass entweder der Upload aus [Schritt 5](#config-upload) nicht unter `/files/alloy/config.alloy` gelandet ist oder das Volume nicht unter `/etc/alloy` eingebunden ist.
- Syntaxfehler in der `config.alloy` brechen den Start ebenfalls ab und werden mit Zeilennummer gemeldet.
- Eine Komponente, die auf eine nicht vorhandene verweist, etwa ein `forward_to` auf einen Receiver, den du weggelassen hast, wird auf dieselbe Weise gemeldet. Jede Log-Pipeline in dieser Anleitung leitet an `loki.write.default` weiter und jede Metrik-Pipeline an `prometheus.remote_write.default`; behalte also die Ziel-Komponente jedes Signals, das du erfasst.

### Es kommen keine Logs in Loki an {#troubleshooting-no-logs}

- Öffne die [Alloy-Oberfläche](#alloy-ui) und sieh dir die Komponente `local.file_match.container_logs` an. Listet sie keine Ziele, ist der Projektpfad `/var/log` nicht unter `/mnt/logs` eingebunden (siehe [Wo die Logdateien liegen](#logs-source)), oder im Projekt laufen noch keine Container.
- Antworten mit `401` oder `403` deuten auf die Zugangsdaten hin: Stelle in Grafana Cloud sicher, dass `LOKI_PASSWORD` das Token selbst ist (beginnend mit `glc_`) und nicht der Name der Access Policy, und dass `LOKI_USER` die numerische User-ID der Loki-Instanz ist.
- Ein `404` bedeutet meist, dass der URL das Suffix `/loki/api/v1/push` fehlt.
- Bei einem selbst betriebenen Loki bedeutet ein `401` mit der Meldung `no org id`, dass die Instanz im mandantenfähigen Modus läuft und eine `tenant_id` erwartet (siehe [In eigene Endpunkte schreiben](#config-self-hosted)).
- Berechtigungsfehler beim Lesen der Logdateien sind unwahrscheinlich: Die Logdateien gehören root, und das Alloy-Image läuft standardmäßig als root. Auftreten können sie, wenn du das Image durch ein eigenes ersetzt, das Rechte abgibt.

### Logzeilen erscheinen doppelt {#troubleshooting-duplicates}

- Das ist das klassische Symptom einer fehlenden Positionsdatei: Ohne das Volume `alloy-data` liest Alloy jede Datei von vorn, sobald der Container neu erstellt wird. Prüfe, ob das Volume existiert und unter dem Pfad eingebunden ist, der an `--storage.path` übergeben wird.

### Es kommen keine Metriken an, oder ein Ziel bleibt down {#troubleshooting-no-metrics}

- Frage `up` in Grafana ab. Ein Ziel mit dem Wert `0` war nicht erreichbar; ein Ziel, das gar nicht auftaucht, wurde nie konfiguriert, oder seine Komponente konnte nicht geladen werden.
- Die häufigste Ursache für ein nicht erreichbares Ziel ist ein nicht veröffentlichter Port. Prüfe die `ports`-Deklaration des Containers, den du abfragst: Innerhalb des Projekts sind nur veröffentlichte Ports erreichbar.
- Prüfe die Schreibweise des internen DNS-Namens. Das ist der Service-Key aus der Compose-Datei oder der in einen Slug umgewandelte Container-Name aus dem mStudio, nicht die Beschreibung, die du eingegeben hast.
- Wenn die Abfrage gelingt, aber nichts gespeichert wird, sieh dir die Remote-Write-Seite an: Ein `404` von einem selbst betriebenen Prometheus bedeutet meist, dass `--web.enable-remote-write-receiver` fehlt oder die URL den falschen Push-Pfad verwendet (`/api/v1/write` statt `/api/prom/push` wie bei Grafana Cloud).
- Bei einem Exporter zeigt die Alloy-Oberfläche den Zustand der Komponente samt Verbindungsfehler. Ein fehlschlagender MySQL-Exporter liegt fast immer an einem falschen Data Source Name, einer fehlenden Berechtigung oder einer Datenbank, die unter diesem Service-Namen nicht erreichbar ist.

### Abfragen sind langsam, oder die Rechnung ist höher als erwartet {#troubleshooting-cardinality}

- Sieh dir die Anzahl aktiver Log-Streams und aktiver Metrik-Zeitreihen an. Zu viele davon kommen fast immer von Labels mit vielen verschiedenen Werten; beschränke dich auf die stabilen Labels und filtere alles andere in LogQL oder PromQL.
- Prüfe deine Scrape-Intervalle. Ein Intervall von wenigen Sekunden über viele Ziele vervielfacht die Datenpunkte pro Minute, die dir berechnet werden.
- Verwende `tail_from_end = true`, wenn du neue, große Logdateien hinzufügst, deren Historie du nicht brauchst.

## Weitere Ressourcen {#further-resources}

- [Grafana-Alloy-Dokumentation](https://grafana.com/docs/alloy/latest/)
- [Komponentenreferenz von Alloy](https://grafana.com/docs/alloy/latest/reference/components/)
- [Referenz der Komponente `loki.source.file`](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.source.file/)
- [Referenz der Komponente `loki.write`](https://grafana.com/docs/alloy/latest/reference/components/loki/loki.write/)
- [Referenz der Komponente `prometheus.scrape`](https://grafana.com/docs/alloy/latest/reference/components/prometheus/prometheus.scrape/)
- [Referenz der Komponente `prometheus.remote_write`](https://grafana.com/docs/alloy/latest/reference/components/prometheus/prometheus.remote_write/)
- [Access Policies in Grafana Cloud](https://grafana.com/docs/grafana-cloud/security-and-account-management/authentication-and-permissions/access-policies/)
- [Abfragesprache LogQL](https://grafana.com/docs/loki/latest/query/)
- [Abfragesprache PromQL](https://prometheus.io/docs/prometheus/latest/querying/basics/)
- [CPU- und RAM-Auslastung über die API abfragen](/docs/v2/api/howtos/query-usage-metrics)
- [Verwaltung und Bereitstellung von containerisierten Anwendungen](/docs/v2/platform/workloads/containers)
- [CLI-Referenz für `mw container`](/docs/v2/cli/reference/container/)
- [CLI-Referenz für `mw stack`](/docs/v2/cli/reference/stack/)

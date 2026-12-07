import React from "react";
import Translate, { translate } from "@docusaurus/Translate";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import MDXComponents from "@theme/MDXComponents";
import {
  AccentBox,
  Badge,
  type BadgeProps,
  Button,
  Content,
  Flex,
  Icon,
  Label,
  LabeledValue,
  Link,
  Section,
  Text,
} from "@mittwald/flow-react-components";
import { IconRss } from "@site/src/icons";
import { scopeLabel } from "@site/src/plugins/deprecations/scopes";
import type {
  DeprecationScope,
  DeprecationStatus,
  DeprecationSummary,
} from "@site/src/plugins/deprecations/types";
import styles from "./styles.module.css";

/*
 * Components used in the MDX the deprecations plugin generates
 * (src/plugins/deprecations/mdx.ts)
 */

/**
 * Formats ISO dates (YYYY-MM-DD) in the current locale. In UTC, so that
 * server and client render the same date.
 */
function useFormatDate(): (isoDate: string) => string {
  const { i18n } = useDocusaurusContext();
  const format = new Intl.DateTimeFormat(
    i18n.localeConfigs[i18n.currentLocale]?.htmlLang ?? i18n.currentLocale,
    { dateStyle: "long", timeZone: "UTC" },
  );
  return (isoDate) => format.format(new Date(isoDate));
}

function SunsetDate({ sunset }: { sunset: string | null | undefined }) {
  const formatDate = useFormatDate();
  if (sunset) {
    return <>{formatDate(sunset)}</>;
  }
  return (
    <Translate
      id="components.Deprecations.notScheduled"
      description="Sunset date of a deprecation that has none yet"
    >
      not scheduled yet
    </Translate>
  );
}

function scopeColor(scope: DeprecationScope): BadgeProps["color"] {
  if (scope === "product") return "violet";
  if (scope === "cli") return "teal";
  return "blue";
}

function ScopeBadges({ scopes }: { scopes: DeprecationScope[] }) {
  return (
    <>
      {scopes.map((scope) => (
        <Badge key={scope} color={scopeColor(scope)}>
          {scope === "product"
            ? translate({
                id: "components.Deprecations.scope.product",
                message: "Product",
                description:
                  "Scope of deprecations of the product in general (not API or CLI)",
              })
            : scopeLabel(scope)}
        </Badge>
      ))}
    </>
  );
}

const announcedLabel = () =>
  translate({
    id: "components.Deprecations.announced",
    message: "Announced",
    description: "Label of the date a deprecation was announced",
  });

const sunsetLabel = () =>
  translate({
    id: "components.Deprecations.sunset",
    message: "Sunset",
    description:
      "Label of the date from which deprecated behaviour is gone (sunset)",
  });

/** Status and scopes of a deprecation, above its title */
export function DeprecationBadges({
  status,
  scopes,
}: {
  status: DeprecationStatus;
  scopes: DeprecationScope[];
}) {
  return (
    <div className={styles.badges}>
      {status === "active" ? (
        <Badge color="orange">
          <Translate
            id="components.Deprecations.status.active"
            description="Badge of a deprecation before its sunset date"
          >
            Deprecated
          </Translate>
        </Badge>
      ) : (
        <Badge color="neutral">
          <Translate
            id="components.Deprecations.status.past"
            description="Badge of a deprecation after its sunset date"
          >
            Sunset reached
          </Translate>
        </Badge>
      )}
      <ScopeBadges scopes={scopes} />
    </div>
  );
}

/** Announcement and sunset date of a deprecation */
export function DeprecationFacts({
  announced,
  sunset,
}: {
  announced: string;
  sunset: string | null;
}) {
  const formatDate = useFormatDate();
  return (
    <div className={styles.facts}>
      <LabeledValue>
        <Label>{announcedLabel()}</Label>
        <Content>{formatDate(announced)}</Content>
      </LabeledValue>
      <LabeledValue>
        <Label>{sunsetLabel()}</Label>
        <Content>
          <SunsetDate sunset={sunset} />
        </Content>
      </LabeledValue>
    </div>
  );
}

function FeedButton({ href, label }: { href: string; label: string }) {
  // A new tab: the feeds are static files, not routes the client-side router
  // could navigate to
  return (
    <Link href={href} target="_blank" className={styles.feedLink}>
      <Button variant="soft" color="secondary">
        <Icon>
          <IconRss />
        </Icon>
        <Text>{label}</Text>
      </Button>
    </Link>
  );
}

/** Subscription box for the feeds of the deprecations */
export function DeprecationFeeds({ rss, atom }: { rss: string; atom: string }) {
  return (
    <AccentBox className={styles.feeds}>
      <Section>
        <Flex align="center" wrap="wrap" gap="m">
          <Flex grow>
            <Text>
              <strong>
                <Translate
                  id="components.Deprecations.feeds.stayInformed"
                  description="Emphasized start of the text of the box with the deprecation feeds"
                >
                  Stay informed:
                </Translate>
              </strong>{" "}
              <Translate
                id="components.Deprecations.feeds.text"
                description="Text of the box with the deprecation feeds; the feeds are in English only"
              >
                subscribe to the feed to be notified about new deprecations.
              </Translate>
            </Text>
          </Flex>
          <Flex wrap="wrap" gap="s">
            <FeedButton
              href={rss}
              label={translate({
                id: "components.Deprecations.feeds.rss",
                message: "RSS feed",
                description: "Label of the button linking to the RSS feed",
              })}
            />
            <FeedButton
              href={atom}
              label={translate({
                id: "components.Deprecations.feeds.atom",
                message: "Atom feed",
                description: "Label of the button linking to the Atom feed",
              })}
            />
          </Flex>
        </Flex>
      </Section>
    </AccentBox>
  );
}

/** Deprecations as table, rendered like a Markdown table */
export function DeprecationTable({
  deprecations,
}: {
  deprecations: DeprecationSummary[];
}) {
  const Table = MDXComponents.table;
  const Anchor = MDXComponents.a;
  const formatDate = useFormatDate();

  return (
    <Table>
      <thead>
        <tr>
          <th>
            <Translate
              id="components.Deprecations.table.deprecation"
              description="Table header of the deprecation column on the deprecations overview"
            >
              Deprecation
            </Translate>
          </th>
          <th>
            <Translate
              id="components.Deprecations.table.scope"
              description="Table header of the scope column on the deprecations overview (product, CLI, API)"
            >
              Scope
            </Translate>
          </th>
          <th>{announcedLabel()}</th>
          <th>{sunsetLabel()}</th>
        </tr>
      </thead>
      <tbody>
        {deprecations.map((d) => (
          <tr key={d.slug}>
            <td>
              <Anchor href={d.permalink}>{d.title}</Anchor>
              <span className={styles.summary}>{d.summary}</span>
            </td>
            <td>
              <div className={styles.badges}>
                <ScopeBadges scopes={d.scopes} />
              </div>
            </td>
            <td>{formatDate(d.announced)}</td>
            <td>
              <SunsetDate sunset={d.sunset} />
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

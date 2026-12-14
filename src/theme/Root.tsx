import React, { PropsWithChildren } from "react";
import { useHistory } from "@docusaurus/router";
import { useBaseUrlUtils } from "@docusaurus/useBaseUrl";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import {
  IconSetProvider,
  IntlProvider,
  RouterProvider,
} from "@mittwald/flow-react-components";
import { proIconSet } from "@mittwald/flow-icons-pro";
import IconMasks from "@site/src/icons/IconMasks";
import "@mittwald/flow-react-components/all.css";

/**
 * Lets Flow links navigate through the Docusaurus router and resolves their
 * absolute hrefs against the base URL, which includes the locale prefix (e.g.
 * `/de/`). Relative hrefs (e.g. `./mcp/` in DocCardList items) stay relative
 * to the current page, as with Docusaurus links.
 */
function FlowRouterProvider({ children }: PropsWithChildren<{}>) {
  const history = useHistory();
  const { withBaseUrl } = useBaseUrlUtils();
  const resolveHref = (href: string) =>
    href.startsWith("/") ? withBaseUrl(href) : href;

  return (
    <RouterProvider
      navigate={(href) => history.push(resolveHref(href))}
      useHref={resolveHref}
    >
      {children}
    </RouterProvider>
  );
}

/**
 * Flow texts (e.g. labels of copy buttons) follow the page language instead
 * of the browser language.
 */
function FlowIntlProvider({ children }: PropsWithChildren<{}>) {
  const { i18n } = useDocusaurusContext();
  return <IntlProvider locale={i18n.currentLocale}>{children}</IntlProvider>;
}

export default function Root({ children }: PropsWithChildren<{}>) {
  return (
    <FlowIntlProvider>
      {/* FontAwesome Pro icons like on flow.mittwald.de; without them
          installed, proIconSet is undefined and Flow keeps its default
          icons (see docusaurus.config.ts) */}
      <IconSetProvider set={proIconSet}>
        <IconMasks />
        <FlowRouterProvider>{children}</FlowRouterProvider>
      </IconSetProvider>
    </FlowIntlProvider>
  );
}

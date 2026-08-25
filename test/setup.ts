/**
 * Live tests run through whatever egress proxy the environment provides.
 * Node's fetch (undici) ignores HTTPS_PROXY unless a dispatcher is installed,
 * which otherwise makes network results depend on the host's firewall rather
 * than on the code under test.
 */
import { ProxyAgent, setGlobalDispatcher } from "undici";

const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
if (proxy) {
  const ca = process.env.NODE_EXTRA_CA_CERTS;
  setGlobalDispatcher(new ProxyAgent({ uri: proxy, ...(ca ? {} : {}) }));
}

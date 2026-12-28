/** The link to PostHog for error reports and usage counts. Loaded only after the reader said yes. */
import { PostHog } from 'posthog-js-lite';
import { cleanExceptions, onlyAllowed, type SentException } from './improveRules';

type Properties = Parameters<PostHog['capture']>[1];

export class Connection extends PostHog {
  private stopped = false;

  constructor(key: string, host: string) {
    super(key, {
      host,
      // Nothing is written to the device, and the random number that PostHog wants is new after every start
      persistence: 'memory',
      personProfiles: 'never',
      disableGeoip: true,
      preloadFeatureFlags: false,
      disableRemoteConfig: true,
      disableSurveys: true,
      captureHistoryEvents: false,
      before_send: (event) => {
        const all = event.properties ?? {};
        const kit = { $lib: all.$lib, $process_person_profile: false, $geoip_disable: true };
        const said = onlyAllowed({ ...all, os: all.$os, browser: all.$browser, browser_version: String(all.$browser_version ?? '') });
        if (event.event !== '$exception') return { ...event, properties: { ...said, ...kit } as Properties };

        const label = [said.place, said.action, said.code].filter(Boolean).join(' ');
        const list = cleanExceptions((all.$exception_list ?? []) as SentException[], label);
        return {
          ...event,
          properties: {
            ...said,
            ...kit,
            $exception_list: list,
            $exception_level: 'error',
            // The names in the built files change with every version, so PostHog could not see that it is the same error
            $exception_fingerprint: [label, list[0]?.type, list[0]?.value].join('|'),
          } as unknown as Properties,
        };
      },
    });
  }

  /** From now on nothing leaves the device, also not what waits in the queue. */
  stop(): void {
    this.stopped = true;
  }

  override fetch(...request: Parameters<PostHog['fetch']>): ReturnType<PostHog['fetch']> {
    return this.stopped ? Promise.resolve(new Response('{}')) : super.fetch(...request);
  }
}

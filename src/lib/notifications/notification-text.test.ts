import { describe, expect, it } from 'vitest';

import type { Translate } from '@/lib/i18n/translate';
import { notificationText } from './notification-text';

const t: Translate = (key, values) => {
  if (key === 'calendarReminderTitle') return 'Calendar reminder';
  if (key === 'calendarReminderBody') return `Upcoming: ${values?.event}`;
  if (key === 'assignedTitle') return 'New conversation assigned';
  if (key === 'assignedBody') {
    return `${values?.actor} assigned ${values?.contact}`;
  }
  return key;
};

describe('notificationText', () => {
  it('localizes a calendar reminder using its event title', () => {
    expect(
      notificationText(
        {
          type: 'artist_calendar_reminder',
          title: 'Calendar reminder',
          body: 'Release planning',
        },
        {},
        t
      )
    ).toEqual({
      title: 'Calendar reminder',
      body: 'Upcoming: Release planning',
    });
  });
});

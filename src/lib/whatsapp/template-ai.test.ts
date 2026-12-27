import { describe, expect, it } from 'vitest'
import {
  normalizeGeneratedTemplate,
  normalizeTemplateLanguage,
  TemplateDraftError,
} from './template-ai'

describe('normalizeGeneratedTemplate', () => {
  it('parses a fenced JSON response into a form-ready draft', () => {
    const draft = normalizeGeneratedTemplate(
      '```json\n' +
        JSON.stringify({
          name: 'Order update!',
          category: 'Utility',
          language: 'en_US',
          header_type: 'text',
          header_content: 'Order {{1}} update',
          body_text: 'Hi {{1}}, your order {{2}} has shipped.',
          footer_text: 'Thanks for shopping with us',
          sample_values: {
            header: ['12345'],
            body: ['Ada', 'ORD-9'],
          },
          buttons: [
            { type: 'URL', text: 'Track order', url: 'https://example.com/orders/{{1}}', example: 'ORD-9' },
            { type: 'QUICK_REPLY', text: 'Stop updates' },
          ],
        }) +
        '\n```',
    )

    expect(draft).toEqual({
      name: 'order_update',
      category: 'Utility',
      language: 'en_US',
      header_format: 'text',
      header_content: 'Order {{1}} update',
      header_sample: '12345',
      body_text: 'Hi {{1}}, your order {{2}} has shipped.',
      body_samples: ['Ada', 'ORD-9'],
      footer_text: 'Thanks for shopping with us',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Stop updates' },
        {
          type: 'URL',
          text: 'Track order',
          url: 'https://example.com/orders/{{1}}',
          example: 'ORD-9',
        },
      ],
    })
  })

  it('renumbers named variables and falls back for missing samples', () => {
    const draft = normalizeGeneratedTemplate(
      JSON.stringify({
        name: 'welcome',
        category: 'Marketing',
        body_text: 'Hey {{customer_name}}, welcome to {{brand}}!',
        sample_values: { body: ['Ada'] },
      }),
    )

    expect(draft.body_text).toBe('Hey {{1}}, welcome to {{2}}!')
    expect(draft.body_samples).toEqual(['Ada', 'Sample'])
    expect(draft.header_format).toBe('none')
  })

  it('sanitizes unsupported fields and invalid buttons', () => {
    const draft = normalizeGeneratedTemplate(
      JSON.stringify({
        name: '123 Promo!',
        category: 'Authentication',
        language: 'pt-br',
        header_type: 'image',
        header_content: 'ignored',
        body_text: 'Big sale today only.',
        footer_text: 'x'.repeat(100),
        buttons: [
          { type: 'URL', text: 'Bad url', url: 'javascript:alert(1)' },
          { type: 'COPY_CODE', text: 'Use code' },
          { type: 'PHONE_NUMBER', text: 'Call us', phone_number: '+1 (555) 123-4567' },
          { type: 'QUICK_REPLY', text: 'Yes please' },
          { type: 'UNKNOWN', text: 'Nope' },
          { type: 'URL', text: 'Shop', url: 'https://example.com/sale' },
        ],
      }),
      { category: 'Marketing', language: 'es_ES' },
    )

    expect(draft.name).toBe('tpl_123_promo')
    expect(draft.category).toBe('Marketing')
    expect(draft.language).toBe('es_ES')
    expect(draft.header_format).toBe('none')
    expect(draft.header_content).toBe('')
    expect(draft.footer_text).toHaveLength(60)
    expect(draft.buttons).toEqual([
      { type: 'QUICK_REPLY', text: 'Yes please' },
      { type: 'PHONE_NUMBER', text: 'Call us', phone_number: '+15551234567' },
      { type: 'URL', text: 'Shop', url: 'https://example.com/sale' },
    ])
  })

  it('throws a typed error when output is not usable JSON', () => {
    expect(() => normalizeGeneratedTemplate('Sorry, I cannot help')).toThrow(
      TemplateDraftError,
    )
    expect(() =>
      normalizeGeneratedTemplate(JSON.stringify({ name: 'empty' })),
    ).toThrow(TemplateDraftError)
  })

  it('normalizes template language codes', () => {
    expect(normalizeTemplateLanguage('pt-br')).toBe('pt_BR')
    expect(normalizeTemplateLanguage('EN')).toBe('en')
    expect(normalizeTemplateLanguage('not a code')).toBe('en_US')
    expect(normalizeTemplateLanguage(undefined, 'fr_FR')).toBe('fr_FR')
  })
})

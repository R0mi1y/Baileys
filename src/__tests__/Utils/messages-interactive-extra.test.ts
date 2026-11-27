import { proto } from '../../../WAProto/index.js'
import type { MessageContentGenerationOptions } from '../../Types'
import { generateWAMessageContent, getInteractiveReply } from '../../Utils/messages'

const baseOptions: MessageContentGenerationOptions = {
	upload: async () => {
		throw new Error('upload should not be called without media')
	}
}

describe('native-flow url and copy buttons', () => {
	it('builds cta_url and cta_copy buttons next to quick replies', async () => {
		const content = await generateWAMessageContent(
			{
				text: 'Pague com Pix',
				buttons: [
					{ id: 'pix', displayText: 'Copiar código Pix', type: 'copy', copyCode: '00020126...' },
					{ id: 'site', displayText: 'Ver no site', type: 'url', url: 'https://loja.example/p/1' },
					{ id: 'ok', displayText: 'Já paguei' }
				]
			},
			baseOptions
		)

		const buttons = content.interactiveMessage?.nativeFlowMessage?.buttons
		expect(buttons?.map(b => b.name)).toEqual(['cta_copy', 'cta_url', 'quick_reply'])
		expect(JSON.parse(buttons?.[0]?.buttonParamsJson || '{}')).toEqual({
			display_text: 'Copiar código Pix',
			id: 'pix',
			copy_code: '00020126...'
		})
		expect(JSON.parse(buttons?.[1]?.buttonParamsJson || '{}')).toEqual({
			display_text: 'Ver no site',
			url: 'https://loja.example/p/1',
			merchant_url: 'https://loja.example/p/1'
		})
	})

	it('only counts quick replies in the limit of 3', async () => {
		const content = await generateWAMessageContent(
			{
				text: 'Opções',
				buttons: [
					{ id: 'a', displayText: 'A' },
					{ id: 'b', displayText: 'B' },
					{ id: 'c', displayText: 'C' },
					{ id: 'u', displayText: 'Site', type: 'url', url: 'https://x.example' }
				]
			},
			baseOptions
		)
		expect(content.interactiveMessage?.nativeFlowMessage?.buttons).toHaveLength(4)
	})

	it('rejects a copy button without code and a url button without url', async () => {
		await expect(
			generateWAMessageContent({ text: 'x', buttons: [{ id: 'p', displayText: 'Pix', type: 'copy' }] }, baseOptions)
		).rejects.toMatchObject({ output: { statusCode: 400 } })
		await expect(
			generateWAMessageContent({ text: 'x', buttons: [{ id: 'u', displayText: 'Site', type: 'url' }] }, baseOptions)
		).rejects.toMatchObject({ output: { statusCode: 400 } })
	})
})

describe('carousel', () => {
	it('builds a carouselMessage with one interactive message per card', async () => {
		const content = await generateWAMessageContent(
			{
				text: 'Nossos serviços',
				footer: 'Barbearia',
				carousel: {
					cards: [
						{ title: 'Corte', body: 'A partir de R$ 40', buttons: [{ id: 'svc:1', displayText: 'Escolher' }] },
						{
							title: 'Barba',
							body: 'R$ 40',
							footer: '30 min',
							buttons: [
								{ id: 'svc:2', displayText: 'Escolher' },
								{ id: 'svc:2:info', displayText: 'Ver no site', type: 'url', url: 'https://x.example/2' }
							]
						}
					]
				}
			},
			baseOptions
		)

		const interactive = content.interactiveMessage
		expect(interactive?.body?.text).toBe('Nossos serviços')
		expect(interactive?.footer?.text).toBe('Barbearia')
		const cards = interactive?.carouselMessage?.cards
		expect(cards).toHaveLength(2)
		expect(cards?.[0]?.header?.title).toBe('Corte')
		expect(cards?.[0]?.header?.hasMediaAttachment).toBe(false)
		expect(cards?.[0]?.body?.text).toBe('A partir de R$ 40')
		expect(cards?.[1]?.footer?.text).toBe('30 min')
		expect(cards?.[1]?.nativeFlowMessage?.buttons?.map(b => b.name)).toEqual(['quick_reply', 'cta_url'])

		// survives a protobuf round trip (what actually goes on the wire)
		const bytes = proto.Message.encode(content).finish()
		const decoded = proto.Message.decode(bytes)
		expect(decoded.interactiveMessage?.carouselMessage?.cards).toHaveLength(2)
	})

	it('rejects empty, too many cards, and cards without buttons', async () => {
		await expect(generateWAMessageContent({ text: 'x', carousel: { cards: [] } }, baseOptions)).rejects.toMatchObject({
			output: { statusCode: 400 }
		})
		const eleven = Array.from({ length: 11 }, (_, i) => ({
			body: `c${i}`,
			buttons: [{ id: `${i}`, displayText: 'Ok' }]
		}))
		await expect(generateWAMessageContent({ text: 'x', carousel: { cards: eleven } }, baseOptions)).rejects.toMatchObject(
			{ output: { statusCode: 400 } }
		)
		await expect(
			generateWAMessageContent({ text: 'x', carousel: { cards: [{ body: 'a', buttons: [] }] } }, baseOptions)
		).rejects.toMatchObject({ output: { statusCode: 400 } })
	})
})

describe('getInteractiveReply', () => {
	it('reads a native-flow quick reply', () => {
		expect(
			getInteractiveReply({
				interactiveResponseMessage: {
					body: { text: 'Corte' },
					nativeFlowResponseMessage: { name: 'quick_reply', paramsJson: '{"id":"svc:1"}', version: 3 }
				}
			})
		).toEqual({ id: 'svc:1', text: 'Corte', kind: 'native_flow' })
	})

	it('reads a native-flow list selection, also inside an ephemeral message', () => {
		expect(
			getInteractiveReply({
				ephemeralMessage: {
					message: {
						interactiveResponseMessage: {
							body: { text: 'Sex 28/11' },
							nativeFlowResponseMessage: { name: 'single_select', paramsJson: '{"id":"day:2026-11-28"}' }
						}
					}
				}
			})
		).toEqual({ id: 'day:2026-11-28', text: 'Sex 28/11', kind: 'native_flow' })
	})

	it('reads legacy buttons, lists and template replies', () => {
		expect(getInteractiveReply({ buttonsResponseMessage: { selectedButtonId: 'b1', selectedDisplayText: 'Sim' } })).toEqual(
			{ id: 'b1', text: 'Sim', kind: 'buttons' }
		)
		expect(
			getInteractiveReply({ listResponseMessage: { title: '10:00', singleSelectReply: { selectedRowId: 't10' } } })
		).toEqual({ id: 't10', text: '10:00', kind: 'list' })
		expect(
			getInteractiveReply({ templateButtonReplyMessage: { selectedId: 'x', selectedDisplayText: 'X' } })
		).toEqual({ id: 'x', text: 'X', kind: 'template' })
	})

	it('ignores plain text and broken params', () => {
		expect(getInteractiveReply({ conversation: 'oi' })).toBeUndefined()
		expect(
			getInteractiveReply({
				interactiveResponseMessage: { body: { text: 'a' }, nativeFlowResponseMessage: { paramsJson: 'not json' } }
			})
		).toBeUndefined()
		expect(getInteractiveReply(undefined)).toBeUndefined()
	})
})

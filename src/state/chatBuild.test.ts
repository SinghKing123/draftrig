import { describe, expect, it, vi } from 'vitest'
import '@/parts'
import { useDoc } from '@/state/doc'
import { useDrafter } from '@/state/drafter'
import { projects } from '@/cloud/projects'

const parts = () => useDoc.getState().doc.order.length
const saved = (id: string) => useDrafter.getState().chats.find((c) => c.id === id)?.doc?.order.length ?? 0

describe('a chat keeps the build it made', () => {
  it('is not overwritten by a bench it did not fill, and comes back when reopened', () => {
    useDoc.getState().newDoc()
    const a = useDrafter.getState().newChat()
    useDoc.getState().addPart('resistor-axial')
    useDoc.getState().addPart('led-5mm')
    useDrafter.getState().captureDoc(a)
    expect(saved(a)).toBe(2)

    /* What a reload did on the live site: the chat shown again, its bench empty. */
    const b = useDrafter.getState().newChat()
    expect(parts()).toBe(0)
    useDrafter.setState({ activeId: a })
    useDrafter.getState().captureDoc(a)
    expect(saved(a)).toBe(2)

    useDrafter.getState().openChat(a)
    expect(parts()).toBe(2)
    useDrafter.getState().openChat(b)
    expect(parts()).toBe(0)
  })

  it('deleting the open chat leaves a fresh chat and a clear bench', () => {
    const c = useDrafter.getState().newChat()
    useDoc.getState().addPart('resistor-axial')
    useDrafter.getState().captureDoc(c)
    useDrafter.getState().deleteChat(c)
    expect(useDrafter.getState().activeId).toBeNull()
    expect(parts()).toBe(0)
  })

  it('fetches a lost build back from Your builds', async () => {
    useDoc.getState().newDoc()
    useDoc.getState().addPart('resistor-axial')
    const filed = useDoc.getState().doc
    useDoc.getState().newDoc()
    const load = vi.spyOn(projects, 'load').mockResolvedValue({ id: 'p1', name: 'x', updatedAt: '', parts: 1, remote: false, doc: filed })
    const lost = useDrafter.getState().newChat()
    useDrafter.setState({
      chats: useDrafter.getState().chats.map((ch) => (ch.id === lost ? { ...ch, doc: null, projectId: 'p1', entries: [{ id: 'e', kind: 'say', text: 'built' }] } : ch)),
    })
    useDrafter.getState().openChat(lost)
    await vi.waitFor(() => expect(parts()).toBe(1))
    expect(saved(lost)).toBe(1)
    load.mockRestore()
  })
})

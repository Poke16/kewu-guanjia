Component({
  properties: {
    mode: { type: String, value: 'selector' },
    range: { type: Array, value: [] },
    value: { type: null, value: 0 },
    start: { type: String, value: '' },
    end: { type: String, value: '' },
    format: { type: String, value: '' },
    title: { type: String, value: '' }
  },
  data: { visible: false, options: [] },
  observers: {
    'range, value, mode': function (range, value, mode) {
      if (mode !== 'selector') return
      this.setData({
        options: (range || []).map((label, index) => ({ label: String(label), value: index }))
      })
    }
  },
  methods: {
    open() { this.setData({ visible: true }) },
    close() { this.setData({ visible: false }) },
    onVisibleChange(event) {
      if (!event.detail.visible) this.close()
    },
    confirmSelector(event) {
      const value = Number(event.detail.value[0])
      this.setData({ visible: false })
      this.triggerEvent('change', { value })
    },
    confirmDate(event) {
      this.setData({ visible: false })
      this.triggerEvent('change', { value: event.detail.value })
    }
  }
})

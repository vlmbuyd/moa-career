async function chooseOption(trigger, value) {
  await trigger.click()
  const list = trigger.page().getByRole('listbox')
  const options = list.getByRole('option')
  const index = await options.evaluateAll(
    (items, target) => items.findIndex((item) => item.dataset.value === target),
    String(value),
  )
  if (index < 0) throw Error('선택 항목을 찾을 수 없어요. ' + value)
  await options.nth(index).click()
}
module.exports = { chooseOption }

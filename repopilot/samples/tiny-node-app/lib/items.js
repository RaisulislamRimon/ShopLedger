const items = [{ id: 'a1', name: 'Notebook' }];

function getItem(id) {
  return items.find((item) => item.id === id);
}

module.exports = { getItem };

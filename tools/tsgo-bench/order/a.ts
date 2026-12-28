interface A {
  type: 'a';
  parent: N;
  value: N;
}
interface B {
  type: 'b';
  parent: N;
  body: N;
}
interface C {
  type: 'c';
  parent?: undefined;
}
type N = A | B | C;
export function f(node: N) {
  let current: N = node;
  while (current.parent) {
    const { parent }: N = current;
    switch (parent.type) {
      case 'a':
        if (parent.value === current) {
          return;
        }
        break;
      case 'b':
        return;
    }
    current = parent;
  }
}

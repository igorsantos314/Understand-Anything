// Static runtime fixtures for the computed-method test.
//
// These classes contain exactly the JavaScript patterns used by the test
// fixtures. Importing them exercises real runtime semantics without eval,
// `new Function`, `vm`, or any dynamically constructed code string.
export class Declaration {
  ["method" + "0"]() {
    return 1;
  }

  method1() {}
}

export class Assignment {
  method1() {}
}
Assignment.prototype["method" + "0"] = function () {};

export class PropertyDefinition {
  method1() {}
}
Object.defineProperty(PropertyDefinition.prototype, "method" + "0", {
  value() {},
});

export class Reflection {
  method1() {}
}
Reflect.defineProperty(Reflection.prototype, "method" + "0", {
  value() {},
});

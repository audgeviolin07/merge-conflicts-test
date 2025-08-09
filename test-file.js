// Test file for conflict resolution demo
function calculateSum(a, b) {
    // This is the original implementation
    return a + b;
}

function greetUser(name) {
    return "Hello, " + name + "!";
}

function processData(data) {
    console.log("Processing data...");
    return data.map(item => item * 2);
}

module.exports = {
    calculateSum,
    greetUser,
    processData
};
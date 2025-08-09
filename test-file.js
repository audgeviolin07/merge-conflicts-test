// Test file for conflict resolution demo - Feature Branch Version
function calculateSum(a, b) {
    // Enhanced implementation with validation
    if (typeof a !== 'number' || typeof b !== 'number') {
        throw new Error('Both parameters must be numbers');
    }
    return a + b;
}

function greetUser(name) {
    // More personalized greeting
    const timeOfDay = new Date().getHours() < 12 ? 'morning' : 'afternoon';
    return `Good ${timeOfDay}, ${name}! Welcome back!`;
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
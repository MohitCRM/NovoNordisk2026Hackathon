const mongoose = require("mongoose");
const {Schema} = mongoose;

const medicineSchema = new Schema({
    
});

const Medicine = mongoose.model("medicine",medicineSchema);

module.exports = Medicine;
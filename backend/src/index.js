require("dotenv").config();
const express = require("express");
const cors = require("cors");
const main = require("./config/db");
const countryRoutes = require("./routes/country");
const seriesRoutes = require("./routes/series");
const pythonRoutes = require("./routes/python");
const app = express();

app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
app.use(express.json());
// app.use("/countries", countryRoutes);
app.use("/series", seriesRoutes);
// app.use("/python", pythonRoutes);

const initialiseconnection = async () => {
    try {
        await Promise.all([main()]);
        console.log("DB Connected");
        app.listen(process.env.PORT, () => {
            console.log("Listening at port number : " + process.env.PORT);
        })
    }
    catch (err) {
        console.log("ERROR : " + err.message);
    }
}

initialiseconnection();
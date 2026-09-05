// const axios = require('axios');

// // Calls the Python FastAPI server to trigger the pipeline
// const triggerPipeline = async (req, res) => {
//   try {
//     const response = await axios.post('http://localhost:8000/trigger-pipeline');
//     res.status(200).json({ success: true, data: response.data });
//   } catch (error) {
//     console.error("Error triggering python pipeline:", error.message);
//     res.status(500).json({ 
//         success: false, 
//         message: "Failed to trigger pipeline", 
//         error: error.response?.data || error.message 
//     });
//   }
// };

// module.exports = {
//   triggerPipeline
// };
